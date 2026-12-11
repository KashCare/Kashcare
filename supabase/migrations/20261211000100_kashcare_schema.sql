-- KashCare Phase 1, migration 1 of 5: schemas, enums, tables and indexes.
--
-- Additive and idempotent: it only creates objects in the new `kashcare` and
-- `kashcare_private` schemas, and never touches `public` or the legacy
-- create_my_workspace function. Safe to run more than once.
--
-- Conventions
--   * every row carries tenant_id; cross-table references are composite
--     (tenant_id, id) so a row can never point into another practice
--   * timestamps are timestamptz (UTC); money is integer paise
--   * clinical tables carry deleted_at / deleted_by / delete_reason (soft delete)

-- ---------------------------------------------------------------------------
-- Preflight
-- ---------------------------------------------------------------------------
do $$
declare
  missing text;
begin
  -- SECURITY DEFINER functions write audit events and counters that no user can
  -- write directly, so the owner of these objects must bypass RLS.
  -- On Supabase, migrations run as `postgres`, which has BYPASSRLS.
  if not exists (
    select 1 from pg_roles
    where rolname = current_user and (rolsuper or rolbypassrls)
  ) then
    raise exception 'KashCare migrations must run as a role with BYPASSRLS (Supabase: postgres). Current role: %', current_user;
  end if;

  select string_agg(r, ', ') into missing
  from unnest(array['anon', 'authenticated', 'service_role']) as r
  where not exists (select 1 from pg_roles where rolname = r);
  if missing is not null then
    raise exception 'Expected Supabase roles are missing: %', missing;
  end if;

  if to_regprocedure('auth.uid()') is null or to_regprocedure('auth.jwt()') is null then
    raise exception 'Supabase auth.uid() / auth.jwt() are missing.';
  end if;
end
$$;

create schema if not exists kashcare;
create schema if not exists kashcare_private;

revoke all on schema kashcare from public;
revoke all on schema kashcare_private from public;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
do $$
declare
  spec record;
begin
  for spec in
    select * from (values
      ('tenant_type',       array['solo', 'clinic', 'campus']),
      ('member_role',       array['owner', 'clinic_admin', 'clinician', 'front_desk', 'campus_coordinator', 'client', 'guardian']),
      ('membership_status', array['invited', 'active', 'suspended', 'removed']),
      ('client_status',     array['active', 'archived', 'discharged']),
      ('episode_status',    array['open', 'on_hold', 'closed']),
      ('session_status',    array['scheduled', 'completed', 'cancelled', 'no_show', 'rescheduled']),
      ('session_kind',      array['individual', 'group']),
      ('session_mode',      array['in_person', 'video', 'phone']),
      ('attendance_status', array['expected', 'attended', 'no_show', 'cancelled']),
      ('note_template',     array['soap', 'dap', 'free_form', 'intake', 'closure']),
      ('note_status',       array['draft', 'signed']),
      ('plan_status',       array['active', 'archived']),
      ('goal_status',       array['active', 'achieved', 'revised', 'discontinued']),
      ('assessment_type',   array['phq9', 'gad7', 'custom']),
      ('consent_type',      array['therapy', 'data_processing', 'information_sharing', 'telehealth']),
      ('consent_status',    array['pending', 'granted', 'revoked']),
      ('consent_method',    array['in_person_signature', 'electronic', 'verbal_recorded']),
      ('consent_giver',     array['client', 'guardian']),
      ('invoice_status',    array['draft', 'issued', 'partially_paid', 'paid', 'waived', 'void']),
      ('payment_method',    array['upi', 'card', 'cash', 'bank_transfer']),
      ('payment_status',    array['pending', 'succeeded', 'failed', 'refunded']),
      ('invitation_status', array['pending', 'accepted', 'revoked', 'expired']),
      ('audit_action',      array['create', 'read', 'update', 'delete', 'export', 'login', 'sign', 'revoke', 'transfer'])
    ) as t(name, labels)
  loop
    if to_regtype('kashcare.' || spec.name) is null then
      execute format(
        'create type kashcare.%I as enum (%s)',
        spec.name,
        (select string_agg(quote_literal(l), ', ') from unnest(spec.labels) l)
      );
    end if;
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- Practice and people
-- ---------------------------------------------------------------------------
create table if not exists kashcare.tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  type kashcare.tenant_type not null,
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$'),
  city text check (city is null or char_length(city) <= 80),
  languages text[] not null default array['en'],
  default_session_minutes integer not null default 50 check (default_session_minutes between 15 and 240),
  default_fee_paise integer not null default 0 check (default_fee_paise between 0 and 100000000),
  timezone text not null default 'Asia/Kolkata',
  gstin text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z0-9]{13}$'),
  legal_name text,
  state_code text check (state_code is null or state_code ~ '^[0-9]{2}$'),
  is_demo boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One row per auth user. Profiles are not tenant-scoped: a person can belong
-- to several practices. Visibility is limited to people who share a practice.
create table if not exists kashcare.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '' check (char_length(full_name) <= 120),
  phone text check (phone is null or char_length(phone) <= 20),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists kashcare.tenant_memberships (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references kashcare.tenants (id) on delete restrict,
  user_id uuid not null references kashcare.profiles (id) on delete restrict,
  roles kashcare.member_role[] not null check (cardinality(roles) between 1 and 7),
  status kashcare.membership_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, user_id),
  unique (tenant_id, id)
);

create table if not exists kashcare.invitations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references kashcare.tenants (id) on delete restrict,
  email text not null check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  roles kashcare.member_role[] not null check (cardinality(roles) between 1 and 7),
  token_hash text not null unique,
  invited_by uuid references kashcare.profiles (id) on delete set null,
  expires_at timestamptz not null,
  status kashcare.invitation_status not null default 'pending',
  accepted_by uuid references kashcare.profiles (id) on delete set null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id)
);

create table if not exists kashcare.locations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references kashcare.tenants (id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  address text,
  city text,
  is_virtual boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id)
);

-- ---------------------------------------------------------------------------
-- Clients and guardians
-- ---------------------------------------------------------------------------
create table if not exists kashcare.clients (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references kashcare.tenants (id) on delete restrict,
  client_code text not null,
  first_name text not null check (char_length(btrim(first_name)) between 1 and 80),
  last_name text check (last_name is null or char_length(last_name) <= 80),
  preferred_name text check (preferred_name is null or char_length(preferred_name) <= 80),
  date_of_birth date check (date_of_birth is null or date_of_birth > date '1900-01-01'),
  gender text check (gender is null or char_length(gender) <= 40),
  phone text check (phone is null or char_length(phone) <= 20),
  email text check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  preferred_language text,
  referral_source text,
  emergency_contact_name text,
  emergency_contact_phone text,
  emergency_contact_relation text,
  status kashcare.client_status not null default 'active',
  primary_clinician_id uuid references kashcare.profiles (id) on delete restrict,
  closure_summary text,
  archived_at timestamptz,
  discharged_at timestamptz,
  portal_user_id uuid references auth.users (id) on delete set null,
  created_by uuid default auth.uid() references kashcare.profiles (id) on delete set null,
  deleted_at timestamptz,
  deleted_by uuid references kashcare.profiles (id) on delete set null,
  delete_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, client_code)
);

create table if not exists kashcare.guardians (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references kashcare.tenants (id) on delete restrict,
  full_name text not null check (char_length(btrim(full_name)) between 1 and 120),
  phone text,
  email text check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  portal_user_id uuid references auth.users (id) on delete set null,
  created_by uuid default auth.uid() references kashcare.profiles (id) on delete set null,
  deleted_at timestamptz,
  deleted_by uuid references kashcare.profiles (id) on delete set null,
  delete_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id)
);

create table if not exists kashcare.client_guardians (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  client_id uuid not null,
  guardian_id uuid not null,
  relationship text not null check (char_length(btrim(relationship)) between 1 and 60),
  has_legal_authority boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (client_id, guardian_id),
  foreign key (tenant_id, client_id) references kashcare.clients (tenant_id, id) on delete restrict,
  foreign key (tenant_id, guardian_id) references kashcare.guardians (tenant_id, id) on delete restrict
);

-- ---------------------------------------------------------------------------
-- Episodes of care
-- ---------------------------------------------------------------------------
create table if not exists kashcare.episodes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  client_id uuid not null,
  primary_clinician_id uuid not null references kashcare.profiles (id) on delete restrict,
  start_date date not null default (now() at time zone 'Asia/Kolkata')::date,
  end_date date,
  presenting_concern text,
  status kashcare.episode_status not null default 'open',
  discharge_summary text,
  closed_at timestamptz,
  created_by uuid default auth.uid() references kashcare.profiles (id) on delete set null,
  deleted_at timestamptz,
  deleted_by uuid references kashcare.profiles (id) on delete set null,
  delete_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, client_id, id),
  check (end_date is null or end_date >= start_date),
  check ((status = 'closed') = (closed_at is not null)),
  foreign key (tenant_id, client_id) references kashcare.clients (tenant_id, id) on delete restrict
);

-- Who is (and was) responsible for an episode. A transfer closes one row and
-- opens another, so history is never lost.
create table if not exists kashcare.episode_assignments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  episode_id uuid not null,
  clinician_id uuid not null references kashcare.profiles (id) on delete restrict,
  assigned_from timestamptz not null default now(),
  assigned_to timestamptz,
  reason text,
  created_by uuid references kashcare.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  check (assigned_to is null or assigned_to >= assigned_from),
  foreign key (tenant_id, episode_id) references kashcare.episodes (tenant_id, id) on delete restrict
);

-- ---------------------------------------------------------------------------
-- Scheduling
-- ---------------------------------------------------------------------------
create table if not exists kashcare.sessions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references kashcare.tenants (id) on delete restrict,
  clinician_id uuid not null references kashcare.profiles (id) on delete restrict,
  location_id uuid,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  kind kashcare.session_kind not null default 'individual',
  mode kashcare.session_mode not null default 'in_person',
  status kashcare.session_status not null default 'scheduled',
  series_id uuid,
  recurrence_rule text,
  fee_paise integer check (fee_paise is null or fee_paise >= 0),
  cancelled_at timestamptz,
  cancel_reason text,
  created_by uuid default auth.uid() references kashcare.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  check (ends_at > starts_at),
  check (ends_at - starts_at <= interval '12 hours'),
  foreign key (tenant_id, location_id) references kashcare.locations (tenant_id, id) on delete restrict
);

-- An individual session has one participant; a group session has several.
create table if not exists kashcare.session_participants (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  session_id uuid not null,
  client_id uuid not null,
  episode_id uuid,
  attendance kashcare.attendance_status not null default 'expected',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_id, client_id),
  unique (tenant_id, id),
  foreign key (tenant_id, session_id) references kashcare.sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, client_id) references kashcare.clients (tenant_id, id) on delete restrict,
  -- the episode, when given, must belong to the same client
  foreign key (tenant_id, client_id, episode_id) references kashcare.episodes (tenant_id, client_id, id) on delete restrict
);

-- ---------------------------------------------------------------------------
-- Clinical documentation
-- ---------------------------------------------------------------------------
create table if not exists kashcare.notes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  client_id uuid not null,
  episode_id uuid not null,
  session_id uuid,
  author_id uuid not null references kashcare.profiles (id) on delete restrict,
  template kashcare.note_template not null default 'soap',
  content jsonb not null default '{}'::jsonb check (jsonb_typeof(content) = 'object'),
  status kashcare.note_status not null default 'draft',
  signed_at timestamptz,
  signed_by uuid references kashcare.profiles (id) on delete restrict,
  amends_note_id uuid,
  deleted_at timestamptz,
  deleted_by uuid references kashcare.profiles (id) on delete set null,
  delete_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  check ((status = 'signed') = (signed_at is not null and signed_by is not null)),
  foreign key (tenant_id, client_id, episode_id) references kashcare.episodes (tenant_id, client_id, id) on delete restrict,
  foreign key (tenant_id, session_id) references kashcare.sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, amends_note_id) references kashcare.notes (tenant_id, id) on delete restrict
);

create table if not exists kashcare.treatment_plans (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  client_id uuid not null,
  episode_id uuid not null,
  review_date date,
  status kashcare.plan_status not null default 'active',
  created_by uuid default auth.uid() references kashcare.profiles (id) on delete set null,
  deleted_at timestamptz,
  deleted_by uuid references kashcare.profiles (id) on delete set null,
  delete_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, client_id, episode_id) references kashcare.episodes (tenant_id, client_id, id) on delete restrict
);

create table if not exists kashcare.treatment_goals (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  plan_id uuid not null,
  description text not null check (char_length(btrim(description)) between 1 and 500),
  interventions text,
  target_date date,
  status kashcare.goal_status not null default 'active',
  progress integer not null default 0 check (progress between 0 and 100),
  deleted_at timestamptz,
  deleted_by uuid references kashcare.profiles (id) on delete set null,
  delete_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, plan_id) references kashcare.treatment_plans (tenant_id, id) on delete restrict
);

create table if not exists kashcare.note_goal_links (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  note_id uuid not null,
  goal_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (note_id, goal_id),
  foreign key (tenant_id, note_id) references kashcare.notes (tenant_id, id) on delete restrict,
  foreign key (tenant_id, goal_id) references kashcare.treatment_goals (tenant_id, id) on delete restrict
);

-- ---------------------------------------------------------------------------
-- Assessments
-- ---------------------------------------------------------------------------
-- Built-in scales (PHQ-9, GAD-7) have tenant_id null; custom scales belong to
-- one practice.
--   items:   [{"id": "q1", "text": "..."}, ...]
--   scoring: {"min": 0, "max": 3, "bands": [{"min": 0, "max": 4, "label": "Minimal"}, ...]}
create table if not exists kashcare.assessments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references kashcare.tenants (id) on delete restrict,
  type kashcare.assessment_type not null,
  code text not null check (code ~ '^[a-z0-9_]{2,40}$'),
  name text not null,
  version integer not null default 1 check (version >= 1),
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 200),
  scoring jsonb not null check (jsonb_typeof(scoring) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((type = 'custom') = (tenant_id is not null))
);

create unique index if not exists assessments_code_key
  on kashcare.assessments (coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), code, version);

create table if not exists kashcare.assessment_results (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  client_id uuid not null,
  episode_id uuid not null,
  session_id uuid,
  assessment_id uuid not null references kashcare.assessments (id) on delete restrict,
  answers jsonb not null,
  total_score integer not null,
  severity_band text,
  administered_by uuid references kashcare.profiles (id) on delete restrict,
  administered_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references kashcare.profiles (id) on delete set null,
  delete_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, client_id, episode_id) references kashcare.episodes (tenant_id, client_id, id) on delete restrict,
  foreign key (tenant_id, session_id) references kashcare.sessions (tenant_id, id) on delete restrict
);

-- ---------------------------------------------------------------------------
-- Documents (files live in a private storage bucket; links are signed)
-- ---------------------------------------------------------------------------
create table if not exists kashcare.documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  client_id uuid not null,
  episode_id uuid,
  storage_path text not null unique,
  kind text not null default 'other' check (kind ~ '^[a-z_]{2,40}$'),
  file_name text not null check (char_length(file_name) <= 255),
  uploaded_by uuid default auth.uid() references kashcare.profiles (id) on delete set null,
  deleted_at timestamptz,
  deleted_by uuid references kashcare.profiles (id) on delete set null,
  delete_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, client_id) references kashcare.clients (tenant_id, id) on delete restrict,
  foreign key (tenant_id, client_id, episode_id) references kashcare.episodes (tenant_id, client_id, id) on delete restrict
);

-- ---------------------------------------------------------------------------
-- Consent
-- ---------------------------------------------------------------------------
create table if not exists kashcare.consents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  client_id uuid not null,
  type kashcare.consent_type not null,
  status kashcare.consent_status not null default 'pending',
  method kashcare.consent_method,
  granted_at timestamptz,
  revoked_at timestamptz,
  revoke_reason text,
  given_by kashcare.consent_giver not null default 'client',
  guardian_id uuid,
  template_version text,
  document_id uuid,
  recorded_by uuid default auth.uid() references kashcare.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  check (status = 'pending' or (granted_at is not null and method is not null)),
  check ((status = 'revoked') = (revoked_at is not null)),
  check ((given_by = 'guardian') = (guardian_id is not null)),
  foreign key (tenant_id, client_id) references kashcare.clients (tenant_id, id) on delete restrict,
  foreign key (tenant_id, guardian_id) references kashcare.guardians (tenant_id, id) on delete restrict,
  foreign key (tenant_id, document_id) references kashcare.documents (tenant_id, id) on delete restrict
);

-- At most one live (pending or granted) consent per client and purpose.
create unique index if not exists consents_one_live_per_type
  on kashcare.consents (client_id, type)
  where status in ('pending', 'granted');

-- ---------------------------------------------------------------------------
-- Billing (GST-ready fields; amounts in paise)
-- ---------------------------------------------------------------------------
create table if not exists kashcare.invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  client_id uuid not null,
  number text not null,
  issued_on date,
  due_on date,
  status kashcare.invoice_status not null default 'draft',
  subtotal_paise integer not null default 0 check (subtotal_paise >= 0),
  cgst_paise integer not null default 0 check (cgst_paise >= 0),
  sgst_paise integer not null default 0 check (sgst_paise >= 0),
  igst_paise integer not null default 0 check (igst_paise >= 0),
  total_paise integer not null default 0,
  place_of_supply text check (place_of_supply is null or place_of_supply ~ '^[0-9]{2}$'),
  sac_code text check (sac_code is null or sac_code ~ '^[0-9]{4,8}$'),
  notes text,
  created_by uuid default auth.uid() references kashcare.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, number),
  check (total_paise = subtotal_paise + cgst_paise + sgst_paise + igst_paise),
  check (due_on is null or issued_on is null or due_on >= issued_on),
  foreign key (tenant_id, client_id) references kashcare.clients (tenant_id, id) on delete restrict
);

create table if not exists kashcare.invoice_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  invoice_id uuid not null,
  session_id uuid,
  description text not null check (char_length(btrim(description)) between 1 and 200),
  amount_paise integer not null check (amount_paise >= 0),
  waived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, invoice_id) references kashcare.invoices (tenant_id, id) on delete restrict,
  foreign key (tenant_id, session_id) references kashcare.sessions (tenant_id, id) on delete restrict
);

create table if not exists kashcare.payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  invoice_id uuid not null,
  amount_paise integer not null check (amount_paise > 0),
  method kashcare.payment_method not null,
  provider text not null default 'mock' check (provider ~ '^[a-z_]{2,30}$'),
  provider_ref text,
  status kashcare.payment_status not null default 'pending',
  received_at timestamptz,
  recorded_by uuid default auth.uid() references kashcare.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  check (status <> 'succeeded' or received_at is not null),
  foreign key (tenant_id, invoice_id) references kashcare.invoices (tenant_id, id) on delete restrict
);

-- ---------------------------------------------------------------------------
-- Audit trail (append-only; see migration 2 for the guard triggers)
-- ---------------------------------------------------------------------------
create table if not exists kashcare.audit_events (
  id bigint generated always as identity primary key,
  tenant_id uuid references kashcare.tenants (id) on delete restrict,
  actor_id uuid,
  actor_roles kashcare.member_role[],
  action kashcare.audit_action not null,
  entity_type text not null,
  entity_id uuid,
  occurred_at timestamptz not null default now(),
  ip inet,
  user_agent text,
  reason text,
  -- column NAMES that changed, never their values
  changed_fields text[]
);

-- ---------------------------------------------------------------------------
-- Private bookkeeping (never exposed through the API)
-- ---------------------------------------------------------------------------
create table if not exists kashcare_private.counters (
  tenant_id uuid not null references kashcare.tenants (id) on delete restrict,
  kind text not null,
  value bigint not null default 0,
  primary key (tenant_id, kind)
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------
create index if not exists memberships_user_idx on kashcare.tenant_memberships (user_id) where status = 'active';
create index if not exists invitations_tenant_idx on kashcare.invitations (tenant_id, status);
create index if not exists locations_tenant_idx on kashcare.locations (tenant_id);

create index if not exists clients_tenant_status_idx on kashcare.clients (tenant_id, status) where deleted_at is null;
create index if not exists clients_primary_clinician_idx on kashcare.clients (tenant_id, primary_clinician_id) where deleted_at is null;
create index if not exists guardians_tenant_idx on kashcare.guardians (tenant_id) where deleted_at is null;
create index if not exists client_guardians_guardian_idx on kashcare.client_guardians (tenant_id, guardian_id);

create index if not exists episodes_client_idx on kashcare.episodes (tenant_id, client_id, status) where deleted_at is null;
create index if not exists episodes_clinician_idx on kashcare.episodes (tenant_id, primary_clinician_id, status) where deleted_at is null;
create index if not exists episode_assignments_current_idx on kashcare.episode_assignments (tenant_id, clinician_id, episode_id) where assigned_to is null;
create unique index if not exists episode_assignments_one_current
  on kashcare.episode_assignments (episode_id, clinician_id) where assigned_to is null;

create index if not exists sessions_clinician_time_idx on kashcare.sessions (tenant_id, clinician_id, starts_at);
create index if not exists sessions_time_idx on kashcare.sessions (tenant_id, starts_at, status);
create index if not exists session_participants_client_idx on kashcare.session_participants (tenant_id, client_id);
create index if not exists session_participants_episode_idx on kashcare.session_participants (tenant_id, episode_id);

create index if not exists notes_episode_idx on kashcare.notes (tenant_id, episode_id, status) where deleted_at is null;
create index if not exists notes_client_idx on kashcare.notes (tenant_id, client_id) where deleted_at is null;
create index if not exists notes_author_status_idx on kashcare.notes (tenant_id, author_id, status) where deleted_at is null;
create index if not exists notes_session_idx on kashcare.notes (tenant_id, session_id);

create index if not exists plans_episode_idx on kashcare.treatment_plans (tenant_id, episode_id, status) where deleted_at is null;
create index if not exists goals_plan_idx on kashcare.treatment_goals (tenant_id, plan_id, status) where deleted_at is null;
create index if not exists note_goal_links_goal_idx on kashcare.note_goal_links (tenant_id, goal_id);

create index if not exists results_client_idx on kashcare.assessment_results (tenant_id, client_id, administered_at) where deleted_at is null;
create index if not exists results_episode_idx on kashcare.assessment_results (tenant_id, episode_id) where deleted_at is null;

create index if not exists documents_client_idx on kashcare.documents (tenant_id, client_id) where deleted_at is null;
create index if not exists consents_client_idx on kashcare.consents (tenant_id, client_id, type, status);

create index if not exists invoices_client_idx on kashcare.invoices (tenant_id, client_id, status);
create index if not exists invoices_status_idx on kashcare.invoices (tenant_id, status, due_on);
create index if not exists invoice_items_invoice_idx on kashcare.invoice_items (tenant_id, invoice_id);
create index if not exists invoice_items_session_idx on kashcare.invoice_items (tenant_id, session_id);
create index if not exists payments_invoice_idx on kashcare.payments (tenant_id, invoice_id, status);

create index if not exists audit_tenant_time_idx on kashcare.audit_events (tenant_id, occurred_at desc);
create index if not exists audit_entity_idx on kashcare.audit_events (tenant_id, entity_type, entity_id, occurred_at desc);
create index if not exists audit_actor_idx on kashcare.audit_events (tenant_id, actor_id, occurred_at desc);
