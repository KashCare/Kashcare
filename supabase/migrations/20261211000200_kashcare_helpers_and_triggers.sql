-- KashCare Phase 1, migration 2 of 5: private helpers, audit trail and integrity triggers.
--
-- Helpers live in kashcare_private, which the Data API never exposes. They are
-- SECURITY DEFINER so RLS policies can call them without recursing into the
-- policies of the tables they read, and every one pins search_path = ''.

-- ---------------------------------------------------------------------------
-- Membership and role helpers
-- ---------------------------------------------------------------------------

-- Roles of a given user in a practice (active memberships only). No MFA check:
-- used for validation and for recording actor roles in the audit trail.
create or replace function kashcare_private.roles_of(p_tenant uuid, p_user uuid)
returns kashcare.member_role[]
language sql stable security definer set search_path = ''
as $$
  select m.roles
  from kashcare.tenant_memberships m
  where m.tenant_id = p_tenant
    and m.user_id = p_user
    and m.status = 'active'
$$;

-- A user who has enrolled a verified MFA factor must be at aal2 to act.
create or replace function kashcare_private.mfa_ok()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or not exists (
        select 1 from auth.mfa_factors f
        where f.user_id = auth.uid() and f.status::text = 'verified'
      )
$$;

-- Roles of the signed-in user in a practice; null when not an active member
-- or when MFA is required but not satisfied.
create or replace function kashcare_private.my_roles(p_tenant uuid)
returns kashcare.member_role[]
language sql stable security definer set search_path = ''
as $$
  select case
    when auth.uid() is null or p_tenant is null then null
    when not kashcare_private.mfa_ok() then null
    else kashcare_private.roles_of(p_tenant, auth.uid())
  end
$$;

create or replace function kashcare_private.has_role(p_tenant uuid, p_roles kashcare.member_role[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(kashcare_private.my_roles(p_tenant) && p_roles, false)
$$;

-- Any staff role (clients and guardians are not staff).
create or replace function kashcare_private.is_staff(p_tenant uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select kashcare_private.has_role(
    p_tenant,
    array['owner', 'clinic_admin', 'clinician', 'front_desk', 'campus_coordinator']::kashcare.member_role[]
  )
$$;

create or replace function kashcare_private.is_clinician(p_tenant uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select kashcare_private.has_role(p_tenant, array['clinician']::kashcare.member_role[])
$$;

-- Roles that run the front office: see every client's demographics and schedule.
create or replace function kashcare_private.is_front_office(p_tenant uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select kashcare_private.has_role(
    p_tenant,
    array['owner', 'clinic_admin', 'front_desk', 'campus_coordinator']::kashcare.member_role[]
  )
$$;

create or replace function kashcare_private.is_billing(p_tenant uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select kashcare_private.has_role(
    p_tenant,
    array['owner', 'clinic_admin', 'front_desk']::kashcare.member_role[]
  )
$$;

create or replace function kashcare_private.is_admin(p_tenant uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select kashcare_private.has_role(p_tenant, array['owner', 'clinic_admin']::kashcare.member_role[])
$$;

-- Used by validation triggers: is this user an active clinician in the practice?
create or replace function kashcare_private.is_active_clinician(p_tenant uuid, p_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(kashcare_private.roles_of(p_tenant, p_user) @> array['clinician']::kashcare.member_role[], false)
$$;

-- Does the signed-in user share any practice with p_user?
create or replace function kashcare_private.shares_tenant(p_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null
     and kashcare_private.mfa_ok()
     and exists (
       select 1
       from kashcare.tenant_memberships me
       join kashcare.tenant_memberships other on other.tenant_id = me.tenant_id
       where me.user_id = auth.uid()
         and me.status = 'active'
         and other.user_id = p_user
         and other.status <> 'removed'
     )
$$;

-- ---------------------------------------------------------------------------
-- Care-team helpers (clinical access)
-- ---------------------------------------------------------------------------

-- The signed-in clinician currently holds an assignment on this episode.
create or replace function kashcare_private.assigned_to_episode(p_tenant uuid, p_episode uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select kashcare_private.is_clinician(p_tenant)
     and exists (
       select 1
       from kashcare.episode_assignments a
       join kashcare.episodes e on e.id = a.episode_id and e.tenant_id = a.tenant_id
       where a.tenant_id = p_tenant
         and a.episode_id = p_episode
         and a.clinician_id = auth.uid()
         and a.assigned_to is null
         and e.deleted_at is null
     )
$$;

-- The client's care team: their primary clinician, plus any clinician currently
-- assigned to one of their episodes.
create or replace function kashcare_private.on_care_team(p_tenant uuid, p_client uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select kashcare_private.is_clinician(p_tenant)
     and (
       exists (
         select 1 from kashcare.clients c
         where c.tenant_id = p_tenant
           and c.id = p_client
           and c.deleted_at is null
           and c.primary_clinician_id = auth.uid()
       )
       or exists (
         select 1
         from kashcare.episode_assignments a
         join kashcare.episodes e on e.id = a.episode_id and e.tenant_id = a.tenant_id
         where a.tenant_id = p_tenant
           and e.client_id = p_client
           and e.deleted_at is null
           and a.clinician_id = auth.uid()
           and a.assigned_to is null
       )
     )
$$;

-- One rule for "may this user see this client", shared by the RLS policy and
-- read_client_profile(). Front office sees every client; clinicians see their
-- care team's clients.
create or replace function kashcare_private.can_see_client(p_tenant uuid, p_client uuid, p_primary uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select kashcare_private.is_front_office(p_tenant)
      or (kashcare_private.is_clinician(p_tenant)
          and (p_primary = auth.uid() or kashcare_private.on_care_team(p_tenant, p_client)))
$$;

-- One rule for "may this user see this episode's clinical content": its
-- primary clinician or a clinician currently assigned to it.
create or replace function kashcare_private.can_see_episode(p_tenant uuid, p_episode uuid, p_primary uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select kashcare_private.is_clinician(p_tenant)
     and (p_primary = auth.uid() or kashcare_private.assigned_to_episode(p_tenant, p_episode))
$$;

-- Notes are readable by their author and by clinicians assigned to the episode.
create or replace function kashcare_private.can_read_note(p_tenant uuid, p_episode uuid, p_author uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select kashcare_private.is_clinician(p_tenant)
     and (p_author = auth.uid() or kashcare_private.assigned_to_episode(p_tenant, p_episode))
$$;

create or replace function kashcare_private.note_assigned(p_tenant uuid, p_note uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from kashcare.notes n
    where n.tenant_id = p_tenant and n.id = p_note and n.deleted_at is null
      and kashcare_private.assigned_to_episode(p_tenant, n.episode_id)
  )
$$;

create or replace function kashcare_private.plan_assigned(p_tenant uuid, p_plan uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from kashcare.treatment_plans p
    where p.tenant_id = p_tenant and p.id = p_plan and p.deleted_at is null
      and kashcare_private.assigned_to_episode(p_tenant, p.episode_id)
  )
$$;

create or replace function kashcare_private.guardian_on_care_team(p_tenant uuid, p_guardian uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from kashcare.client_guardians cg
    where cg.tenant_id = p_tenant and cg.guardian_id = p_guardian
      and kashcare_private.on_care_team(p_tenant, cg.client_id)
  )
$$;

create or replace function kashcare_private.session_visible_to_clinician(p_tenant uuid, p_session uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select kashcare_private.is_clinician(p_tenant)
     and (
       exists (
         select 1 from kashcare.sessions s
         where s.tenant_id = p_tenant and s.id = p_session and s.clinician_id = auth.uid()
       )
       or exists (
         select 1 from kashcare.session_participants sp
         where sp.tenant_id = p_tenant and sp.session_id = p_session
           and kashcare_private.on_care_team(p_tenant, sp.client_id)
       )
     )
$$;

create or replace function kashcare_private.invoice_on_care_team(p_tenant uuid, p_invoice uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from kashcare.invoices i
    where i.tenant_id = p_tenant and i.id = p_invoice
      and kashcare_private.on_care_team(p_tenant, i.client_id)
  )
$$;

-- Is there a live, granted consent of this type? Used to block information
-- sharing when consent is missing or revoked.
create or replace function kashcare_private.has_active_consent(
  p_tenant uuid, p_client uuid, p_type kashcare.consent_type
)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from kashcare.consents c
    where c.tenant_id = p_tenant and c.client_id = p_client
      and c.type = p_type and c.status = 'granted'
  )
$$;

-- True only inside KashCare's own SECURITY DEFINER functions (create_tenant,
-- accept_invitation), which set it transaction-locally. set_config is not
-- callable through the Data API, so users cannot set it themselves.
create or replace function kashcare_private.in_system_context()
returns boolean
language sql stable set search_path = ''
as $$
  select coalesce(current_setting('kashcare.system', true), '') = 'on'
$$;

-- ---------------------------------------------------------------------------
-- Counters and small utilities
-- ---------------------------------------------------------------------------
create or replace function kashcare_private.next_counter(p_tenant uuid, p_kind text)
returns bigint
language sql volatile security definer set search_path = ''
as $$
  insert into kashcare_private.counters as c (tenant_id, kind, value)
  values (p_tenant, p_kind, 1)
  on conflict (tenant_id, kind) do update set value = c.value + 1
  returning c.value
$$;

create or replace function kashcare_private.safe_inet(p_value text)
returns inet
language plpgsql immutable set search_path = ''
as $$
begin
  if p_value is null or btrim(p_value) = '' then
    return null;
  end if;
  return btrim(p_value)::inet;
exception when others then
  return null;
end
$$;

-- ---------------------------------------------------------------------------
-- Audit trail
-- ---------------------------------------------------------------------------

-- The only way rows get into audit_events. Never called with values, only
-- with entity ids and column names.
create or replace function kashcare_private.log_event(
  p_tenant uuid,
  p_action kashcare.audit_action,
  p_entity_type text,
  p_entity_id uuid,
  p_reason text default null,
  p_changed_fields text[] default null,
  p_ip inet default null,
  p_user_agent text default null
)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_headers jsonb;
begin
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    v_headers := null;
  end;

  insert into kashcare.audit_events (
    tenant_id, actor_id, actor_roles, action, entity_type, entity_id,
    reason, changed_fields, ip, user_agent
  ) values (
    p_tenant,
    auth.uid(),
    case when auth.uid() is null then null else kashcare_private.roles_of(p_tenant, auth.uid()) end,
    p_action,
    p_entity_type,
    p_entity_id,
    left(p_reason, 500),
    p_changed_fields,
    coalesce(p_ip, kashcare_private.safe_inet(split_part(v_headers ->> 'x-forwarded-for', ',', 1))),
    left(coalesce(p_user_agent, v_headers ->> 'user-agent'), 300)
  );
end
$$;

-- Row-change trigger: records create / update / delete (soft) / sign / revoke
-- with the NAMES of changed columns only.
create or replace function kashcare_private.audit_row_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_new jsonb := to_jsonb(new);
  v_old jsonb;
  v_tenant uuid;
  v_action kashcare.audit_action;
  v_fields text[];
  v_reason text;
begin
  v_tenant := coalesce(
    (v_new ->> 'tenant_id')::uuid,
    case when tg_table_name = 'tenants' then (v_new ->> 'id')::uuid end
  );
  if v_tenant is null then
    return new; -- built-in reference data (e.g. PHQ-9) has no practice
  end if;

  if tg_op = 'INSERT' then
    v_action := 'create';
  else
    v_old := to_jsonb(old);
    select array_agg(n.key order by n.key)
      into v_fields
      from jsonb_each(v_new) as n
     where n.value is distinct from (v_old -> n.key)
       and n.key <> 'updated_at';

    if v_fields is null then
      return new; -- nothing actually changed
    end if;

    if v_old ->> 'deleted_at' is null and v_new ->> 'deleted_at' is not null then
      v_action := 'delete';
      v_reason := v_new ->> 'delete_reason';
    elsif tg_table_name = 'notes' and v_old ->> 'status' = 'draft' and v_new ->> 'status' = 'signed' then
      v_action := 'sign';
    elsif tg_table_name = 'consents' and v_new ->> 'status' = 'revoked' and v_old ->> 'status' <> 'revoked' then
      v_action := 'revoke';
    else
      v_action := 'update';
    end if;
  end if;

  perform kashcare_private.log_event(
    v_tenant, v_action, tg_table_name, (v_new ->> 'id')::uuid, v_reason, v_fields
  );
  return new;
end
$$;

create or replace function kashcare_private.audit_events_append_only()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'audit_events is append-only' using errcode = '42501';
end
$$;

drop trigger if exists audit_events_no_update_delete on kashcare.audit_events;
create trigger audit_events_no_update_delete
  before update or delete on kashcare.audit_events
  for each row execute function kashcare_private.audit_events_append_only();

drop trigger if exists audit_events_no_truncate on kashcare.audit_events;
create trigger audit_events_no_truncate
  before truncate on kashcare.audit_events
  for each statement execute function kashcare_private.audit_events_append_only();

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------
create or replace function kashcare_private.touch_updated_at()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- Integrity guards
-- ---------------------------------------------------------------------------
create or replace function kashcare_private.guard_tenants()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.is_demo is distinct from old.is_demo then
    raise exception 'is_demo cannot be changed after a practice is created' using errcode = '42501';
  end if;
  if new.type is distinct from old.type then
    raise exception 'practice type cannot be changed' using errcode = '42501';
  end if;
  return new;
end
$$;

create or replace function kashcare_private.guard_memberships()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_type kashcare.tenant_type;
begin
  -- Phase 1 has no client portal: client and guardian roles are not granted.
  if new.roles && array['client', 'guardian']::kashcare.member_role[] then
    raise exception 'role_not_available' using errcode = '22023',
      hint = 'Client and guardian access arrives with the client portal.';
  end if;

  select t.type into v_type from kashcare.tenants t where t.id = new.tenant_id;
  if 'campus_coordinator' = any (new.roles) and v_type <> 'campus' then
    raise exception 'campus_coordinator is only available to campus practices' using errcode = '22023';
  end if;

  if tg_op = 'UPDATE' then
    if new.tenant_id <> old.tenant_id or new.user_id <> old.user_id then
      raise exception 'membership tenant and user cannot change' using errcode = '42501';
    end if;

    -- Changes made directly by a signed-in user. The service role has no
    -- auth.uid(); create_tenant / accept_invitation run in system context.
    if auth.uid() is not null and not kashcare_private.in_system_context() then
      if old.user_id = auth.uid()
         and (new.roles is distinct from old.roles or new.status is distinct from old.status) then
        raise exception 'cannot_change_own_membership' using errcode = '42501';
      end if;
      if not kashcare_private.has_role(new.tenant_id, array['owner']::kashcare.member_role[])
         and ('owner' = any (old.roles) or 'owner' = any (new.roles)) then
        raise exception 'only an owner can grant or remove the owner role' using errcode = '42501';
      end if;
    end if;
  end if;

  return new;
end
$$;

create or replace function kashcare_private.ensure_owner_remains()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from kashcare.tenant_memberships m
    where m.tenant_id = new.tenant_id and m.status = 'active' and 'owner' = any (m.roles)
  ) then
    raise exception 'a practice must keep at least one active owner' using errcode = '23514';
  end if;
  return null;
end
$$;

create or replace function kashcare_private.guard_invitations()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if old.status <> 'pending' then
    raise exception 'invitation is no longer pending' using errcode = '42501';
  end if;
  if new.email <> old.email or new.roles <> old.roles or new.token_hash <> old.token_hash
     or new.tenant_id <> old.tenant_id or new.expires_at <> old.expires_at then
    raise exception 'only the status of an invitation can change' using errcode = '42501';
  end if;
  return new;
end
$$;

create or replace function kashcare_private.guard_clients()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and new.client_code is null then
    new.client_code := 'C-' || lpad(kashcare_private.next_counter(new.tenant_id, 'client')::text, 4, '0');
  end if;
  if tg_op = 'UPDATE' and new.client_code is distinct from old.client_code then
    raise exception 'client_code cannot change' using errcode = '42501';
  end if;
  if new.primary_clinician_id is not null
     and (tg_op = 'INSERT' or new.primary_clinician_id is distinct from old.primary_clinician_id)
     and not kashcare_private.is_active_clinician(new.tenant_id, new.primary_clinician_id) then
    raise exception 'primary clinician must be an active clinician in this practice' using errcode = '23514';
  end if;
  return new;
end
$$;

create or replace function kashcare_private.guard_episodes()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (new.client_id <> old.client_id or new.tenant_id <> old.tenant_id) then
    raise exception 'an episode cannot move to another client' using errcode = '42501';
  end if;
  if (tg_op = 'INSERT' or new.primary_clinician_id is distinct from old.primary_clinician_id)
     and not kashcare_private.is_active_clinician(new.tenant_id, new.primary_clinician_id) then
    raise exception 'primary clinician must be an active clinician in this practice' using errcode = '23514';
  end if;
  return new;
end
$$;

-- A new episode starts with its primary clinician assigned.
create or replace function kashcare_private.assign_primary_on_episode()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into kashcare.episode_assignments (tenant_id, episode_id, clinician_id, reason, created_by)
  values (new.tenant_id, new.id, new.primary_clinician_id, 'Episode opened', auth.uid());
  return null;
end
$$;

create or replace function kashcare_private.guard_sessions()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (tg_op = 'INSERT' or new.clinician_id is distinct from old.clinician_id)
     and not kashcare_private.is_active_clinician(new.tenant_id, new.clinician_id) then
    raise exception 'session clinician must be an active clinician in this practice' using errcode = '23514';
  end if;
  return new;
end
$$;

create or replace function kashcare_private.guard_notes()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.status = 'signed' then
      raise exception 'note_locked: signed notes cannot be changed; add an amendment instead'
        using errcode = '42501';
    end if;
    if old.deleted_at is not null then
      raise exception 'note has been deleted' using errcode = '42501';
    end if;
    if new.author_id <> old.author_id or new.episode_id <> old.episode_id
       or new.client_id <> old.client_id or new.tenant_id <> old.tenant_id then
      raise exception 'note author, episode and client cannot change' using errcode = '42501';
    end if;
  end if;

  if tg_op = 'INSERT' and not kashcare_private.is_active_clinician(new.tenant_id, new.author_id) then
    raise exception 'note author must be an active clinician in this practice' using errcode = '23514';
  end if;

  if new.session_id is not null
     and (tg_op = 'INSERT' or new.session_id is distinct from old.session_id)
     and not exists (
       select 1 from kashcare.session_participants sp
       where sp.tenant_id = new.tenant_id and sp.session_id = new.session_id and sp.client_id = new.client_id
     ) then
    raise exception 'the client did not take part in that session' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' and new.amends_note_id is not null and not exists (
    select 1 from kashcare.notes n
    where n.tenant_id = new.tenant_id and n.id = new.amends_note_id
      and n.episode_id = new.episode_id and n.status = 'signed'
  ) then
    raise exception 'an amendment must point to a signed note in the same episode' using errcode = '23514';
  end if;

  return new;
end
$$;

-- Scores an assessment from its answers. Results are immutable apart from
-- soft delete.
create or replace function kashcare_private.score_assessment_result()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_items jsonb;
  v_scoring jsonb;
  v_tenant uuid;
  v_min integer;
  v_max integer;
  v_total integer := 0;
  v_answer jsonb;
begin
  if tg_op = 'UPDATE' then
    if (to_jsonb(new) - array['deleted_at', 'deleted_by', 'delete_reason', 'updated_at'])
       <> (to_jsonb(old) - array['deleted_at', 'deleted_by', 'delete_reason', 'updated_at']) then
      raise exception 'assessment results cannot be edited; delete and re-enter instead' using errcode = '42501';
    end if;
    return new;
  end if;

  select a.items, a.scoring, a.tenant_id into v_items, v_scoring, v_tenant
  from kashcare.assessments a where a.id = new.assessment_id;

  if not found or (v_tenant is not null and v_tenant <> new.tenant_id) then
    raise exception 'assessment is not available to this practice' using errcode = '23514';
  end if;

  if jsonb_typeof(new.answers) <> 'array' or jsonb_array_length(new.answers) <> jsonb_array_length(v_items) then
    raise exception 'every item must be answered' using errcode = '22023';
  end if;

  v_min := coalesce((v_scoring ->> 'min')::integer, 0);
  v_max := (v_scoring ->> 'max')::integer;

  for v_answer in select value from jsonb_array_elements(new.answers) loop
    if jsonb_typeof(v_answer) <> 'number'
       or (v_answer #>> '{}')::numeric <> trunc((v_answer #>> '{}')::numeric)
       or (v_answer #>> '{}')::integer < v_min
       or (v_max is not null and (v_answer #>> '{}')::integer > v_max) then
      raise exception 'answer out of range' using errcode = '22023';
    end if;
    v_total := v_total + (v_answer #>> '{}')::integer;
  end loop;

  new.total_score := v_total;
  new.severity_band := (
    select b ->> 'label'
    from jsonb_array_elements(coalesce(v_scoring -> 'bands', '[]'::jsonb)) b
    where v_total between (b ->> 'min')::integer and (b ->> 'max')::integer
    limit 1
  );
  new.administered_by := coalesce(auth.uid(), new.administered_by);
  if new.administered_by is null
     or not kashcare_private.is_active_clinician(new.tenant_id, new.administered_by) then
    raise exception 'assessments must be administered by an active clinician' using errcode = '23514';
  end if;
  return new;
end
$$;

create or replace function kashcare_private.guard_consents()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_dob date;
begin
  if tg_op = 'INSERT' then
    if new.status = 'revoked' then
      raise exception 'a consent cannot be recorded as revoked' using errcode = '22023';
    end if;
    if new.status = 'granted' and new.granted_at is null then
      new.granted_at := now();
    end if;

    select c.date_of_birth into v_dob from kashcare.clients c
    where c.tenant_id = new.tenant_id and c.id = new.client_id;
    if v_dob is not null and v_dob > ((now() at time zone 'Asia/Kolkata')::date - interval '18 years')
       and new.given_by <> 'guardian' then
      raise exception 'guardian_consent_required: the client is a minor' using errcode = '23514';
    end if;

    if new.guardian_id is not null and not exists (
      select 1 from kashcare.client_guardians cg
      where cg.tenant_id = new.tenant_id and cg.client_id = new.client_id
        and cg.guardian_id = new.guardian_id and cg.has_legal_authority
    ) then
      raise exception 'guardian is not linked to this client with legal authority' using errcode = '23514';
    end if;
    return new;
  end if;

  -- UPDATE: pending -> granted, pending -> revoked, granted -> revoked only.
  if old.status = 'revoked' then
    raise exception 'a revoked consent is final; record a new consent instead' using errcode = '42501';
  end if;
  if new.type <> old.type or new.client_id <> old.client_id or new.given_by <> old.given_by
     or new.guardian_id is distinct from old.guardian_id or new.tenant_id <> old.tenant_id then
    raise exception 'consent purpose and giver cannot change' using errcode = '42501';
  end if;
  if old.status = 'granted' and new.status = 'pending' then
    raise exception 'a granted consent cannot return to pending' using errcode = '42501';
  end if;
  if old.status = 'granted' and (new.granted_at <> old.granted_at or new.method <> old.method) then
    raise exception 'granted consent details cannot change' using errcode = '42501';
  end if;
  return new;
end
$$;

create or replace function kashcare_private.guard_invoices()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and new.number is null then
    new.number := 'INV-' || lpad(kashcare_private.next_counter(new.tenant_id, 'invoice')::text, 5, '0');
  end if;
  if tg_op = 'UPDATE' and (new.number <> old.number or new.client_id <> old.client_id) then
    raise exception 'invoice number and client cannot change' using errcode = '42501';
  end if;
  return new;
end
$$;

create or replace function kashcare_private.guard_payments()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if old.status in ('succeeded', 'refunded') then
    raise exception 'a completed payment cannot be edited; record a refund instead' using errcode = '42501';
  end if;
  if new.amount_paise <> old.amount_paise or new.invoice_id <> old.invoice_id then
    raise exception 'payment amount and invoice cannot change' using errcode = '42501';
  end if;
  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- Attach triggers (drop-then-create keeps this migration re-runnable)
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  -- updated_at on every table that has it
  foreach t in array array[
    'tenants', 'profiles', 'tenant_memberships', 'invitations', 'locations', 'clients',
    'guardians', 'client_guardians', 'episodes', 'episode_assignments', 'sessions',
    'session_participants', 'notes', 'treatment_plans', 'treatment_goals', 'note_goal_links',
    'assessments', 'assessment_results', 'documents', 'consents', 'invoices',
    'invoice_items', 'payments'
  ] loop
    execute format('drop trigger if exists touch_updated_at on kashcare.%I', t);
    execute format(
      'create trigger touch_updated_at before update on kashcare.%I
         for each row execute function kashcare_private.touch_updated_at()', t);
  end loop;

  -- audit trail on every tenant-scoped table (profiles are per-person, not per-practice)
  foreach t in array array[
    'tenants', 'tenant_memberships', 'invitations', 'locations', 'clients', 'guardians',
    'client_guardians', 'episodes', 'episode_assignments', 'sessions', 'session_participants',
    'notes', 'treatment_plans', 'treatment_goals', 'note_goal_links', 'assessments',
    'assessment_results', 'documents', 'consents', 'invoices', 'invoice_items', 'payments'
  ] loop
    execute format('drop trigger if exists audit_row_change on kashcare.%I', t);
    execute format(
      'create trigger audit_row_change after insert or update on kashcare.%I
         for each row execute function kashcare_private.audit_row_change()', t);
  end loop;
end
$$;

drop trigger if exists guard_tenants on kashcare.tenants;
create trigger guard_tenants before update on kashcare.tenants
  for each row execute function kashcare_private.guard_tenants();

drop trigger if exists guard_memberships on kashcare.tenant_memberships;
create trigger guard_memberships before insert or update on kashcare.tenant_memberships
  for each row execute function kashcare_private.guard_memberships();

drop trigger if exists ensure_owner_remains on kashcare.tenant_memberships;
create trigger ensure_owner_remains after update on kashcare.tenant_memberships
  for each row execute function kashcare_private.ensure_owner_remains();

drop trigger if exists guard_invitations on kashcare.invitations;
create trigger guard_invitations before update on kashcare.invitations
  for each row execute function kashcare_private.guard_invitations();

drop trigger if exists guard_clients on kashcare.clients;
create trigger guard_clients before insert or update on kashcare.clients
  for each row execute function kashcare_private.guard_clients();

drop trigger if exists guard_episodes on kashcare.episodes;
create trigger guard_episodes before insert or update on kashcare.episodes
  for each row execute function kashcare_private.guard_episodes();

drop trigger if exists assign_primary_on_episode on kashcare.episodes;
create trigger assign_primary_on_episode after insert on kashcare.episodes
  for each row execute function kashcare_private.assign_primary_on_episode();

drop trigger if exists guard_sessions on kashcare.sessions;
create trigger guard_sessions before insert or update on kashcare.sessions
  for each row execute function kashcare_private.guard_sessions();

drop trigger if exists guard_notes on kashcare.notes;
create trigger guard_notes before insert or update on kashcare.notes
  for each row execute function kashcare_private.guard_notes();

drop trigger if exists score_assessment_result on kashcare.assessment_results;
create trigger score_assessment_result before insert or update on kashcare.assessment_results
  for each row execute function kashcare_private.score_assessment_result();

drop trigger if exists guard_consents on kashcare.consents;
create trigger guard_consents before insert or update on kashcare.consents
  for each row execute function kashcare_private.guard_consents();

drop trigger if exists guard_invoices on kashcare.invoices;
create trigger guard_invoices before insert or update on kashcare.invoices
  for each row execute function kashcare_private.guard_invoices();

drop trigger if exists guard_payments on kashcare.payments;
create trigger guard_payments before update on kashcare.payments
  for each row execute function kashcare_private.guard_payments();
