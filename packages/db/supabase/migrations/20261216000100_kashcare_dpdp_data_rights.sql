-- KashCare Phase 1: DPDP data rights (before Step 6).
--
-- Additive and re-runnable. Supports the rights of a data principal under the
-- Digital Personal Data Protection Act 2023 and its Rules. This is a design
-- that supports compliance, not legal advice; practices should confirm the
-- retention period and notice wording with their own legal adviser.
--
-- Adds:
--   * practice privacy settings on tenants: grievance officer contact and a
--     retention period in years (default 3, counted from the last contact)
--   * consents.language: which language the wording was shown in (en / hi)
--   * clients.erasure_requested_at / retain_until / erased_at
--   * data_requests: a log of access, correction, erasure and grievance
--     requests with a reference, a respond-by date and an outcome
--   * export_client_data: one client's data as JSON, logged as an export
--   * apply_erasure_request: removes contact details now, restricts the
--     record and holds clinical records until the retention period ends
--   * complete_erasure: after the retention period, removes the remaining
--     identity and soft-deletes the client
--   * kashcare_booking.privacy: the practice's public privacy contact
--   * list_client_consents also returns the consent language
--
-- No enum values are added or changed.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------
alter table kashcare.tenants
  add column if not exists grievance_officer_name text
    check (grievance_officer_name is null or char_length(btrim(grievance_officer_name)) between 2 and 120),
  add column if not exists grievance_email text
    check (grievance_email is null or grievance_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add column if not exists grievance_phone text
    check (grievance_phone is null or grievance_phone ~ '^\+?[0-9]{8,15}$'),
  add column if not exists retention_years integer not null default 3
    check (retention_years between 1 and 30);

grant update (grievance_officer_name, grievance_email, grievance_phone, retention_years)
  on kashcare.tenants to authenticated;

alter table kashcare.consents
  add column if not exists language text not null default 'en' check (language in ('en', 'hi'));
grant insert (language) on kashcare.consents to authenticated;

alter table kashcare.clients
  add column if not exists erasure_requested_at timestamptz,
  add column if not exists retain_until date,
  add column if not exists erased_at timestamptz;

-- Clinician booking links live at /book/<practice>/<slug>; keep the app's own
-- paths free.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'booking_pages_slug_reserved') then
    alter table kashcare.booking_pages
      add constraint booking_pages_slug_reserved check (slug is null or slug not in ('privacy', 'cancel'));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- A client with an erasure request is restricted: nobody edits, reactivates
-- or schedules them. Only the erasure functions (system context) change it.
-- ---------------------------------------------------------------------------
create or replace function kashcare_private.guard_client_erasure()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if old.erasure_requested_at is not null and not kashcare_private.in_system_context() then
    raise exception 'client_erasure_requested' using errcode = '42501';
  end if;
  if (new.erasure_requested_at is distinct from old.erasure_requested_at
      or new.retain_until is distinct from old.retain_until
      or new.erased_at is distinct from old.erased_at)
     and not kashcare_private.in_system_context() then
    raise exception 'erasure fields change only through the erasure functions' using errcode = '42501';
  end if;
  return new;
end
$$;

drop trigger if exists guard_client_erasure on kashcare.clients;
create trigger guard_client_erasure before update on kashcare.clients
  for each row execute function kashcare_private.guard_client_erasure();

create or replace function kashcare_private.set_system(p_on boolean)
returns void
language sql volatile set search_path = ''
as $$
  select set_config('kashcare.system', case when p_on then 'on' else '' end, true)
$$;


-- Consent history now says which language the wording was shown in. The
-- return type changes, so the function is replaced (it holds no data).
drop function if exists kashcare.list_client_consents(uuid);
create function kashcare.list_client_consents(p_client uuid)
returns table (
  id uuid,
  type kashcare.consent_type,
  status kashcare.consent_status,
  method kashcare.consent_method,
  given_by kashcare.consent_giver,
  guardian_id uuid,
  guardian_name text,
  template_version text,
  language text,
  granted_at timestamptz,
  revoked_at timestamptz,
  revoke_reason text,
  recorded_by uuid,
  recorded_by_name text,
  created_at timestamptz
)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_tenant uuid;
begin
  perform kashcare_private.require_user();
  select c.tenant_id into v_tenant from kashcare.clients c where c.id = p_client and c.deleted_at is null;
  if v_tenant is null
     or not (kashcare_private.is_front_office(v_tenant) or kashcare_private.on_care_team(v_tenant, p_client)) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  return query
    select cs.id, cs.type, cs.status, cs.method, cs.given_by, cs.guardian_id, g.full_name, cs.template_version,
           cs.language, cs.granted_at, cs.revoked_at, cs.revoke_reason, cs.recorded_by, p.full_name, cs.created_at
    from kashcare.consents cs
    left join kashcare.guardians g on g.tenant_id = cs.tenant_id and g.id = cs.guardian_id
    left join kashcare.profiles p on p.id = cs.recorded_by
    where cs.tenant_id = v_tenant and cs.client_id = p_client
    order by cs.created_at desc;
end
$$;
revoke all on function kashcare.list_client_consents(uuid) from public, anon;
grant execute on function kashcare.list_client_consents(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Data requests
-- ---------------------------------------------------------------------------
create table if not exists kashcare.data_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references kashcare.tenants (id) on delete restrict,
  reference text not null check (reference ~ '^DR-[0-9]{4,}$'),
  client_id uuid,
  kind text not null check (kind in ('access', 'correction', 'erasure', 'grievance')),
  status text not null default 'open' check (status in ('open', 'completed', 'declined')),
  received_via text not null check (received_via in ('in_person', 'phone', 'email', 'letter', 'other')),
  received_on date not null,
  respond_by date not null,
  requester_name text not null check (char_length(btrim(requester_name)) between 2 and 120),
  requester_relation text not null default 'self' check (requester_relation in ('self', 'guardian', 'nominee', 'other')),
  contact text check (contact is null or char_length(contact) <= 200),
  -- what was asked, in plain words; never clinical detail
  summary text not null check (char_length(btrim(summary)) between 3 and 1000),
  outcome text check (outcome is null or char_length(outcome) <= 1000),
  closed_at timestamptz,
  closed_by uuid references kashcare.profiles (id) on delete set null,
  recorded_by uuid default auth.uid() references kashcare.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, reference),
  check (respond_by >= received_on),
  check ((status = 'open') = (closed_at is null)),
  check (status = 'open' or outcome is not null),
  check (kind = 'grievance' or client_id is not null),
  foreign key (tenant_id, client_id) references kashcare.clients (tenant_id, id) on delete restrict
);
create index if not exists data_requests_tenant_idx on kashcare.data_requests (tenant_id, status, respond_by);
create index if not exists data_requests_client_idx on kashcare.data_requests (tenant_id, client_id);

alter table kashcare.data_requests enable row level security;
alter table kashcare.data_requests force row level security;
revoke all on kashcare.data_requests from public, anon, authenticated;
grant all on kashcare.data_requests to service_role;
-- No policies and no grants for signed-in users: read and write through the
-- functions below, which check roles and are audited.

drop trigger if exists touch_updated_at on kashcare.data_requests;
create trigger touch_updated_at before update on kashcare.data_requests
  for each row execute function kashcare_private.touch_updated_at();
drop trigger if exists audit_row_change on kashcare.data_requests;
create trigger audit_row_change after insert or update on kashcare.data_requests
  for each row execute function kashcare_private.audit_row_change();

-- Who may see or log a request: front office for any; a clinician for clients
-- on their care team (and grievances they took themselves).
create or replace function kashcare_private.can_handle_request(p_tenant uuid, p_client uuid, p_recorded_by uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select kashcare_private.is_front_office(p_tenant)
      or (kashcare_private.is_clinician(p_tenant)
          and (p_recorded_by = auth.uid()
               or (p_client is not null and kashcare_private.on_care_team(p_tenant, p_client))))
$$;

create or replace function kashcare.log_data_request(
  p_tenant uuid,
  p_client uuid,
  p_kind text,
  p_received_via text,
  p_received_on date,
  p_requester_name text,
  p_requester_relation text,
  p_contact text,
  p_summary text
)
returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_reference text;
  v_received date := coalesce(p_received_on, kashcare_private.ist_today());
begin
  perform kashcare_private.require_user();
  if not kashcare_private.is_staff(p_tenant)
     or not (kashcare_private.is_front_office(p_tenant)
             or (kashcare_private.is_clinician(p_tenant)
                 and (p_client is null or kashcare_private.on_care_team(p_tenant, p_client)))) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_client is not null and not exists (
    select 1 from kashcare.clients c where c.tenant_id = p_tenant and c.id = p_client and c.deleted_at is null
  ) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_received > kashcare_private.ist_today() then
    raise exception 'received_in_future' using errcode = '22023';
  end if;

  v_reference := 'DR-' || lpad(kashcare_private.next_counter(p_tenant, 'data_request')::text, 4, '0');
  insert into kashcare.data_requests (
    tenant_id, reference, client_id, kind, received_via, received_on, respond_by,
    requester_name, requester_relation, contact, summary
  ) values (
    p_tenant, v_reference, p_client, p_kind, p_received_via, v_received, v_received + 30,
    btrim(p_requester_name), coalesce(p_requester_relation, 'self'), nullif(btrim(coalesce(p_contact, '')), ''), btrim(p_summary)
  );
  return v_reference;
end
$$;

create or replace function kashcare.list_data_requests(p_tenant uuid, p_status text default null, p_client uuid default null)
returns table (
  id uuid,
  reference text,
  kind text,
  status text,
  client_id uuid,
  client_code text,
  client_name text,
  client_restricted boolean,
  received_via text,
  received_on date,
  respond_by date,
  requester_name text,
  requester_relation text,
  contact text,
  summary text,
  outcome text,
  closed_at timestamptz,
  closed_by_name text,
  recorded_by_name text,
  created_at timestamptz
)
language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform kashcare_private.require_user();
  if not kashcare_private.is_staff(p_tenant) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform kashcare_private.log_event(p_tenant, 'read', 'data_requests', p_client);

  return query
    select r.id, r.reference, r.kind, r.status, r.client_id, c.client_code,
           case when c.id is null then null
                when c.erased_at is not null then 'Erased client'
                else kashcare_private.display_name(c.first_name, c.last_name, c.preferred_name) end,
           c.erasure_requested_at is not null,
           r.received_via, r.received_on, r.respond_by, r.requester_name, r.requester_relation, r.contact,
           r.summary, r.outcome, r.closed_at, cp.full_name, rp.full_name, r.created_at
    from kashcare.data_requests r
    left join kashcare.clients c on c.tenant_id = r.tenant_id and c.id = r.client_id
    left join kashcare.profiles cp on cp.id = r.closed_by
    left join kashcare.profiles rp on rp.id = r.recorded_by
    where r.tenant_id = p_tenant
      and (p_status is null or (p_status = 'open' and r.status = 'open') or (p_status = 'closed' and r.status <> 'open'))
      and (p_client is null or r.client_id = p_client)
      and kashcare_private.can_handle_request(r.tenant_id, r.client_id, r.recorded_by)
    order by (r.status = 'open') desc, case when r.status = 'open' then r.respond_by end asc, r.created_at desc
    limit 500;
end
$$;

-- Close a request with what was done (or why it was declined). An erasure is
-- completed by apply_erasure_request, which records the outcome itself.
create or replace function kashcare.close_data_request(p_request uuid, p_status text, p_outcome text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_request kashcare.data_requests;
  v_outcome text := btrim(coalesce(p_outcome, ''));
begin
  perform kashcare_private.require_user();
  select * into v_request from kashcare.data_requests r where r.id = p_request for update;
  if not found or not (kashcare_private.is_front_office(v_request.tenant_id) or v_request.recorded_by = auth.uid()) then
    raise exception 'not_found_or_forbidden' using errcode = '42501';
  end if;
  if v_request.status <> 'open' then
    raise exception 'request_already_closed' using errcode = '22023';
  end if;
  if p_status not in ('completed', 'declined') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  if v_request.kind = 'erasure' and p_status = 'completed' then
    raise exception 'use_erasure_action' using errcode = '22023';
  end if;
  if char_length(v_outcome) < 3 then
    raise exception 'outcome_required' using errcode = '22023';
  end if;

  update kashcare.data_requests
     set status = p_status, outcome = left(v_outcome, 1000), closed_at = now(), closed_by = auth.uid()
   where id = v_request.id;
end
$$;

-- ---------------------------------------------------------------------------
-- Export: everything the practice holds about one client, as JSON.
-- Front office gets the administrative record; the client's care team also
-- gets the clinical record they may read. Logged as one `export` event.
-- ---------------------------------------------------------------------------
create or replace function kashcare.export_client_data(p_client uuid, p_reason text)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_client kashcare.clients;
  v_reason text := kashcare_private.require_reason(p_reason);
  v_tenant kashcare.tenants;
  v_clinical boolean;
  v_result jsonb;
begin
  perform kashcare_private.require_user();
  select * into v_client from kashcare.clients c where c.id = p_client and c.deleted_at is null;
  if not found or not kashcare_private.can_see_client(v_client.tenant_id, v_client.id, v_client.primary_clinician_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into v_tenant from kashcare.tenants t where t.id = v_client.tenant_id;
  v_clinical := kashcare_private.on_care_team(v_client.tenant_id, v_client.id);

  v_result := jsonb_build_object(
    'format', 'kashcare-client-export-v1',
    'generated_at', now(),
    'practice', jsonb_build_object('name', v_tenant.name, 'legal_name', v_tenant.legal_name, 'city', v_tenant.city),
    'client', jsonb_build_object(
      'client_code', v_client.client_code,
      'first_name', v_client.first_name, 'last_name', v_client.last_name, 'preferred_name', v_client.preferred_name,
      'date_of_birth', v_client.date_of_birth, 'gender', v_client.gender,
      'phone', v_client.phone, 'email', v_client.email, 'preferred_language', v_client.preferred_language,
      'referral_source', v_client.referral_source,
      'emergency_contact', jsonb_build_object('name', v_client.emergency_contact_name,
        'phone', v_client.emergency_contact_phone, 'relationship', v_client.emergency_contact_relation),
      'status', v_client.status, 'added_on', v_client.created_at,
      'archived_at', v_client.archived_at, 'discharged_at', v_client.discharged_at,
      'erasure_requested_at', v_client.erasure_requested_at, 'records_kept_until', v_client.retain_until
    ),
    'guardians', coalesce((
      select jsonb_agg(jsonb_build_object('name', g.full_name, 'relationship', cg.relationship,
               'phone', g.phone, 'email', g.email, 'has_legal_authority', cg.has_legal_authority) order by g.full_name)
      from kashcare.client_guardians cg
      join kashcare.guardians g on g.tenant_id = cg.tenant_id and g.id = cg.guardian_id and g.deleted_at is null
      where cg.tenant_id = v_client.tenant_id and cg.client_id = v_client.id), '[]'::jsonb),
    'consents', coalesce((
      select jsonb_agg(jsonb_build_object('purpose', cs.type, 'status', cs.status, 'method', cs.method,
               'given_by', cs.given_by, 'wording_version', cs.template_version, 'language', cs.language,
               'granted_at', cs.granted_at, 'revoked_at', cs.revoked_at, 'recorded_at', cs.created_at) order by cs.created_at)
      from kashcare.consents cs where cs.tenant_id = v_client.tenant_id and cs.client_id = v_client.id), '[]'::jsonb),
    'sessions', coalesce((
      select jsonb_agg(jsonb_build_object('starts_at', s.starts_at, 'ends_at', s.ends_at, 'kind', s.kind,
               'mode', s.mode, 'status', s.status, 'attendance', sp.attendance, 'clinician', p.full_name) order by s.starts_at)
      from kashcare.session_participants sp
      join kashcare.sessions s on s.tenant_id = sp.tenant_id and s.id = sp.session_id
      left join kashcare.profiles p on p.id = s.clinician_id
      where sp.tenant_id = v_client.tenant_id and sp.client_id = v_client.id), '[]'::jsonb),
    'invoices', coalesce((
      select jsonb_agg(jsonb_build_object('number', i.number, 'issued_on', i.issued_on, 'status', i.status,
               'total_paise', i.total_paise,
               'payments', coalesce((select jsonb_agg(jsonb_build_object('amount_paise', pm.amount_paise,
                   'method', pm.method, 'status', pm.status, 'received_at', pm.received_at) order by pm.created_at)
                 from kashcare.payments pm where pm.tenant_id = i.tenant_id and pm.invoice_id = i.id), '[]'::jsonb)
             ) order by i.created_at)
      from kashcare.invoices i where i.tenant_id = v_client.tenant_id and i.client_id = v_client.id), '[]'::jsonb),
    'data_requests', coalesce((
      select jsonb_agg(jsonb_build_object('reference', r.reference, 'kind', r.kind, 'status', r.status,
               'received_on', r.received_on, 'closed_at', r.closed_at, 'outcome', r.outcome) order by r.created_at)
      from kashcare.data_requests r where r.tenant_id = v_client.tenant_id and r.client_id = v_client.id), '[]'::jsonb)
  );

  if v_clinical then
    v_result := v_result || jsonb_build_object(
      'clinical_records_included', true,
      'episodes', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'start_date', e.start_date, 'end_date', e.end_date, 'status', e.status,
                 'presenting_concern', e.presenting_concern, 'discharge_summary', e.discharge_summary,
                 'notes', coalesce((
                   select jsonb_agg(jsonb_build_object('template', n.template, 'signed_at', n.signed_at,
                            'amends_earlier_note', n.amends_note_id is not null, 'content', n.content) order by n.signed_at)
                   from kashcare.notes n
                   where n.tenant_id = e.tenant_id and n.episode_id = e.id and n.deleted_at is null and n.status = 'signed'
                     and kashcare_private.can_read_note(n.tenant_id, n.episode_id, n.author_id)), '[]'::jsonb),
                 'treatment_plans', coalesce((
                   select jsonb_agg(jsonb_build_object('status', tp.status, 'review_date', tp.review_date,
                            'goals', coalesce((select jsonb_agg(jsonb_build_object('description', g.description,
                                'interventions', g.interventions, 'target_date', g.target_date, 'status', g.status,
                                'progress', g.progress) order by g.created_at)
                              from kashcare.treatment_goals g
                              where g.tenant_id = tp.tenant_id and g.plan_id = tp.id and g.deleted_at is null), '[]'::jsonb)
                          ) order by tp.created_at)
                   from kashcare.treatment_plans tp
                   where tp.tenant_id = e.tenant_id and tp.episode_id = e.id and tp.deleted_at is null), '[]'::jsonb),
                 'assessments', coalesce((
                   select jsonb_agg(jsonb_build_object('scale', a.name, 'administered_at', ar.administered_at,
                            'total_score', ar.total_score, 'severity', ar.severity_band) order by ar.administered_at)
                   from kashcare.assessment_results ar
                   join kashcare.assessments a on a.id = ar.assessment_id
                   where ar.tenant_id = e.tenant_id and ar.episode_id = e.id and ar.deleted_at is null), '[]'::jsonb)
               ) order by e.start_date)
        from kashcare.episodes e
        where e.tenant_id = v_client.tenant_id and e.client_id = v_client.id and e.deleted_at is null
          and kashcare_private.can_see_episode(e.tenant_id, e.id, e.primary_clinician_id)), '[]'::jsonb),
      'not_included', 'Draft notes, and episodes you are not assigned to.'
    );
  else
    v_result := v_result || jsonb_build_object(
      'clinical_records_included', false,
      'not_included', 'Clinical records (notes, plans, assessments). The client''s clinician can include them.'
    );
  end if;

  perform kashcare_private.log_event(v_client.tenant_id, 'export', 'clients', v_client.id, v_reason);
  return v_result;
end
$$;

-- ---------------------------------------------------------------------------
-- Erasure
-- ---------------------------------------------------------------------------

-- The date clinical records for a client may be erased: the practice's
-- retention period after the client's last contact (latest session, episode
-- or registration).
create or replace function kashcare_private.retention_end(p_tenant uuid, p_client uuid)
returns date
language sql stable security definer set search_path = ''
as $$
  select (greatest(
           (select max((s.starts_at at time zone 'Asia/Kolkata')::date)
              from kashcare.session_participants sp
              join kashcare.sessions s on s.tenant_id = sp.tenant_id and s.id = sp.session_id
             where sp.tenant_id = p_tenant and sp.client_id = p_client
               and s.status in ('completed', 'no_show', 'scheduled') and s.starts_at <= now()),
           (select max(coalesce(e.end_date, e.start_date))
              from kashcare.episodes e where e.tenant_id = p_tenant and e.client_id = p_client),
           (select (c.created_at at time zone 'Asia/Kolkata')::date
              from kashcare.clients c where c.tenant_id = p_tenant and c.id = p_client)
         ) + make_interval(years => (select t.retention_years from kashcare.tenants t where t.id = p_tenant)))::date
$$;

-- Owners and clinic admins act on an open erasure request: contact details
-- are removed now, the record is restricted (archived, can't be edited,
-- reactivated or booked) and clinical records are held until the retention
-- period ends. Completes the request.
create or replace function kashcare.apply_erasure_request(p_request uuid)
returns date
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_request kashcare.data_requests;
  v_client kashcare.clients;
  v_until date;
begin
  perform kashcare_private.require_user();
  select * into v_request from kashcare.data_requests r where r.id = p_request for update;
  if not found or not kashcare_private.is_admin(v_request.tenant_id) then
    raise exception 'not_found_or_forbidden' using errcode = '42501';
  end if;
  if v_request.kind <> 'erasure' or v_request.status <> 'open' then
    raise exception 'request_not_open_erasure' using errcode = '22023';
  end if;
  select * into v_client from kashcare.clients c
   where c.tenant_id = v_request.tenant_id and c.id = v_request.client_id and c.deleted_at is null for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_client.erasure_requested_at is not null then
    raise exception 'client_erasure_requested' using errcode = '22023';
  end if;
  if kashcare_private.client_has_active_episodes(v_client.tenant_id, v_client.id) then
    raise exception 'close_episodes_first' using errcode = '23514';
  end if;
  if exists (
    select 1 from kashcare.session_participants sp
    join kashcare.sessions s on s.tenant_id = sp.tenant_id and s.id = sp.session_id
    where sp.tenant_id = v_client.tenant_id and sp.client_id = v_client.id
      and s.status = 'scheduled' and s.starts_at > now()
  ) then
    raise exception 'cancel_upcoming_sessions_first' using errcode = '23514';
  end if;

  v_until := kashcare_private.retention_end(v_client.tenant_id, v_client.id);

  perform kashcare_private.set_reason('Erasure request ' || v_request.reference);
  perform kashcare_private.set_system(true);

  update kashcare.clients
     set phone = null, email = null, referral_source = null,
         emergency_contact_name = null, emergency_contact_phone = null, emergency_contact_relation = null,
         status = 'archived', archived_at = coalesce(archived_at, now()),
         erasure_requested_at = now(), retain_until = v_until
   where id = v_client.id;

  -- Contact details kept elsewhere for this client.
  update kashcare.booking_requests b
     set name = 'Erased', phone = '+00000000', email = null
   where b.tenant_id = v_client.tenant_id and b.client_id = v_client.id;
  update kashcare.waitlist_entries w
     set status = 'removed', closed_at = now(), close_reason = 'Erasure request ' || v_request.reference, note = null
   where w.tenant_id = v_client.tenant_id and w.client_id = v_client.id and w.status in ('waiting', 'offered');

  update kashcare.data_requests
     set status = 'completed', closed_at = now(), closed_by = auth.uid(),
         outcome = 'Contact details removed and the record restricted. Clinical records are kept until '
                   || to_char(v_until, 'DD Mon YYYY') || ' under the practice''s retention period, then erased.'
   where id = v_request.id;

  perform kashcare_private.set_system(false);
  perform kashcare_private.set_reason(null);
  return v_until;
end
$$;

-- Clients waiting for their retention period to end.
create or replace function kashcare.list_retention_holds(p_tenant uuid)
returns table (client_id uuid, client_code text, erasure_requested_at timestamptz, retain_until date, due boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform kashcare_private.require_user();
  if not kashcare_private.is_admin(p_tenant) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select c.id, c.client_code, c.erasure_requested_at, c.retain_until, c.retain_until <= kashcare_private.ist_today()
    from kashcare.clients c
    where c.tenant_id = p_tenant and c.erasure_requested_at is not null and c.erased_at is null and c.deleted_at is null
    order by c.retain_until, c.client_code;
end
$$;

-- After the retention period: remove the remaining identity and soft-delete
-- the client. Clinical records stay linked only to the client code.
create or replace function kashcare.complete_erasure(p_client uuid, p_reason text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_client kashcare.clients;
  v_reason text := kashcare_private.require_reason(p_reason);
begin
  perform kashcare_private.require_user();
  select * into v_client from kashcare.clients c where c.id = p_client and c.deleted_at is null for update;
  if not found or not kashcare_private.is_admin(v_client.tenant_id) then
    raise exception 'not_found_or_forbidden' using errcode = '42501';
  end if;
  if v_client.erasure_requested_at is null then
    raise exception 'no_erasure_request' using errcode = '22023';
  end if;
  if v_client.retain_until > kashcare_private.ist_today() then
    raise exception 'retention_period_not_over' using errcode = '22023';
  end if;

  perform kashcare_private.set_reason(v_reason);
  perform kashcare_private.set_system(true);
  update kashcare.clients
     set first_name = 'Erased', last_name = null, preferred_name = null, date_of_birth = null, gender = null,
         preferred_language = null, closure_summary = null,
         erased_at = now(), deleted_at = now(), deleted_by = auth.uid(), delete_reason = v_reason
   where id = v_client.id;
  perform kashcare_private.set_system(false);
  perform kashcare_private.set_reason(null);
end
$$;

-- ---------------------------------------------------------------------------
-- The audit viewer resolves data requests to their client.
-- ---------------------------------------------------------------------------
create or replace function kashcare_private.audit_client_of(p_tenant uuid, p_type text, p_id uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select case p_type
    when 'clients' then p_id
    when 'episodes' then (select x.client_id from kashcare.episodes x where x.tenant_id = p_tenant and x.id = p_id)
    when 'notes' then (select x.client_id from kashcare.notes x where x.tenant_id = p_tenant and x.id = p_id)
    when 'consents' then (select x.client_id from kashcare.consents x where x.tenant_id = p_tenant and x.id = p_id)
    when 'assessment_results' then (select x.client_id from kashcare.assessment_results x where x.tenant_id = p_tenant and x.id = p_id)
    when 'treatment_plans' then (select x.client_id from kashcare.treatment_plans x where x.tenant_id = p_tenant and x.id = p_id)
    when 'treatment_goals' then (
      select p.client_id from kashcare.treatment_goals x
      join kashcare.treatment_plans p on p.tenant_id = x.tenant_id and p.id = x.plan_id
      where x.tenant_id = p_tenant and x.id = p_id)
    when 'documents' then (select x.client_id from kashcare.documents x where x.tenant_id = p_tenant and x.id = p_id)
    when 'invoices' then (select x.client_id from kashcare.invoices x where x.tenant_id = p_tenant and x.id = p_id)
    when 'client_guardians' then (select x.client_id from kashcare.client_guardians x where x.tenant_id = p_tenant and x.id = p_id)
    when 'session_participants' then (select x.client_id from kashcare.session_participants x where x.tenant_id = p_tenant and x.id = p_id)
    when 'episode_assignments' then (
      select e.client_id from kashcare.episode_assignments x
      join kashcare.episodes e on e.tenant_id = x.tenant_id and e.id = x.episode_id
      where x.tenant_id = p_tenant and x.id = p_id)
    when 'data_requests' then (select coalesce(x.client_id, p_id) from kashcare.data_requests x where x.tenant_id = p_tenant and x.id = p_id)
    when 'audit_events' then p_id
    else null
  end
$$;

-- ---------------------------------------------------------------------------
-- Public: a practice's privacy contact, for its privacy notice. Only for
-- practices with a live booking page (the same ones page() shows).
-- ---------------------------------------------------------------------------
create or replace function kashcare_booking.privacy(p_practice text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_tenant kashcare.tenants;
begin
  select * into v_tenant from kashcare.tenants t where t.slug = lower(left(p_practice, 60));
  if not found or not exists (
    select 1 from kashcare.booking_pages bp where bp.tenant_id = v_tenant.id and bp.enabled
  ) then
    return null;
  end if;
  return jsonb_build_object(
    'slug', v_tenant.slug, 'name', v_tenant.name, 'legal_name', v_tenant.legal_name, 'city', v_tenant.city,
    'officer', v_tenant.grievance_officer_name, 'email', v_tenant.grievance_email, 'phone', v_tenant.grievance_phone,
    'retention_years', v_tenant.retention_years
  );
end
$$;

-- ---------------------------------------------------------------------------
-- Execute privileges (new functions start executable by PUBLIC)
-- ---------------------------------------------------------------------------
revoke all on function
  kashcare_private.guard_client_erasure(),
  kashcare_private.set_system(boolean),
  kashcare_private.can_handle_request(uuid, uuid, uuid),
  kashcare_private.retention_end(uuid, uuid)
from public, anon, authenticated;

revoke all on function
  kashcare.log_data_request(uuid, uuid, text, text, date, text, text, text, text),
  kashcare.list_data_requests(uuid, text, uuid),
  kashcare.close_data_request(uuid, text, text),
  kashcare.export_client_data(uuid, text),
  kashcare.apply_erasure_request(uuid),
  kashcare.list_retention_holds(uuid),
  kashcare.complete_erasure(uuid, text)
from public, anon;

grant execute on function
  kashcare.log_data_request(uuid, uuid, text, text, date, text, text, text, text),
  kashcare.list_data_requests(uuid, text, uuid),
  kashcare.close_data_request(uuid, text, text),
  kashcare.export_client_data(uuid, text),
  kashcare.apply_erasure_request(uuid),
  kashcare.list_retention_holds(uuid),
  kashcare.complete_erasure(uuid, text)
to authenticated, service_role;

revoke all on function kashcare_booking.privacy(text) from public;
grant execute on function kashcare_booking.privacy(text) to anon, authenticated, service_role;
