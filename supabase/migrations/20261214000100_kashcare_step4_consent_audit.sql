-- KashCare Phase 1, Step 4: consent and the audit log viewer.
--
-- Additive and re-runnable. Adds:
--   * at most one pending-or-granted consent per client per purpose
--     (partial unique index; droppable)
--   * confirm_consent: a pending (requested) consent becomes granted
--   * revoke_consent: revocation with a reason; final (a new consent is
--     recorded if the client agrees again)
--   * list_client_consents: full consent history with who recorded it and
--     which guardian gave it
--   * list_audit_events: the practice's audit trail for owners and clinic
--     admins, filterable, with the client each event concerns. Viewing or
--     exporting the trail is itself logged.
--
-- No columns or tables are added or dropped.

-- ---------------------------------------------------------------------------
-- One live consent per purpose
-- ---------------------------------------------------------------------------
create unique index if not exists consents_one_live_per_type
  on kashcare.consents (tenant_id, client_id, type)
  where status in ('pending', 'granted');

-- Who may record, confirm and revoke consent: front office or the care team.
create or replace function kashcare_private.can_manage_consent(p_tenant uuid, p_client uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select kashcare_private.is_billing(p_tenant) or kashcare_private.on_care_team(p_tenant, p_client)
$$;

-- ---------------------------------------------------------------------------
-- Confirm and revoke
-- ---------------------------------------------------------------------------
create or replace function kashcare.confirm_consent(p_consent uuid, p_method kashcare.consent_method)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_consent kashcare.consents;
begin
  perform kashcare_private.require_user();
  select * into v_consent from kashcare.consents c where c.id = p_consent for update;
  if not found or not kashcare_private.can_manage_consent(v_consent.tenant_id, v_consent.client_id) then
    raise exception 'not_found_or_forbidden' using errcode = '42501';
  end if;
  if v_consent.status <> 'pending' then
    raise exception 'consent_not_pending' using errcode = '22023';
  end if;
  if p_method is null then
    raise exception 'consent_method_required' using errcode = '22023';
  end if;

  update kashcare.consents
     set status = 'granted', granted_at = now(), method = p_method
   where id = v_consent.id;
end
$$;

create or replace function kashcare.revoke_consent(p_consent uuid, p_reason text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_consent kashcare.consents;
  v_reason text := kashcare_private.require_reason(p_reason);
begin
  perform kashcare_private.require_user();
  select * into v_consent from kashcare.consents c where c.id = p_consent for update;
  if not found or not kashcare_private.can_manage_consent(v_consent.tenant_id, v_consent.client_id) then
    raise exception 'not_found_or_forbidden' using errcode = '42501';
  end if;
  if v_consent.status = 'revoked' then
    raise exception 'consent_already_revoked' using errcode = '22023';
  end if;

  perform kashcare_private.set_reason(v_reason);
  update kashcare.consents
     set status = 'revoked', revoked_at = now(), revoke_reason = v_reason
   where id = v_consent.id;
end
$$;

-- ---------------------------------------------------------------------------
-- Consent history for one client, newest first.
-- ---------------------------------------------------------------------------
-- Dropped first: a later migration adds a column to its result, and re-running
-- this file must not fail on the changed return type.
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
           cs.granted_at, cs.revoked_at, cs.revoke_reason, cs.recorded_by, p.full_name, cs.created_at
    from kashcare.consents cs
    left join kashcare.guardians g on g.tenant_id = cs.tenant_id and g.id = cs.guardian_id
    left join kashcare.profiles p on p.id = cs.recorded_by
    where cs.tenant_id = v_tenant and cs.client_id = p_client
    order by cs.created_at desc;
end
$$;

-- ---------------------------------------------------------------------------
-- Audit trail
-- ---------------------------------------------------------------------------

-- The client an audit event concerns, when there is one.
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
    when 'audit_events' then p_id
    else null
  end
$$;

-- Owners and clinic admins only. Newest first; page with p_before (an event
-- id). Viewing writes one `read` event, exporting one `export` event.
create or replace function kashcare.list_audit_events(
  p_tenant uuid,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_actor uuid default null,
  p_action kashcare.audit_action default null,
  p_entity_type text default null,
  p_client uuid default null,
  p_before bigint default null,
  p_limit integer default 50,
  p_export boolean default false
)
returns table (
  id bigint,
  occurred_at timestamptz,
  actor_id uuid,
  actor_name text,
  actor_roles kashcare.member_role[],
  action kashcare.audit_action,
  entity_type text,
  entity_id uuid,
  client_id uuid,
  client_code text,
  reason text,
  changed_fields text[],
  ip inet
)
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), case when p_export then 10000 else 200 end);
begin
  perform kashcare_private.require_user();
  if not kashcare_private.is_admin(p_tenant) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  perform kashcare_private.log_event(
    p_tenant,
    case when p_export then 'export' else 'read' end::kashcare.audit_action,
    'audit_events',
    p_client
  );

  return query
    with events as (
      select a.*, kashcare_private.audit_client_of(a.tenant_id, a.entity_type, a.entity_id) as about
      from kashcare.audit_events a
      where a.tenant_id = p_tenant
        and (p_from is null or a.occurred_at >= p_from)
        and (p_to is null or a.occurred_at < p_to)
        and (p_actor is null or a.actor_id = p_actor)
        and (p_action is null or a.action = p_action)
        and (p_entity_type is null or a.entity_type = p_entity_type)
        and (p_before is null or a.id < p_before)
    )
    select e.id, e.occurred_at, e.actor_id, p.full_name, e.actor_roles, e.action, e.entity_type, e.entity_id,
           e.about, c.client_code, e.reason, e.changed_fields, e.ip
    from events e
    left join kashcare.profiles p on p.id = e.actor_id
    left join kashcare.clients c on c.tenant_id = p_tenant and c.id = e.about
    where p_client is null or e.about = p_client
    order by e.id desc
    limit v_limit;
end
$$;

-- ---------------------------------------------------------------------------
-- Execute privileges
-- ---------------------------------------------------------------------------
revoke all on function
  kashcare_private.can_manage_consent(uuid, uuid),
  kashcare_private.audit_client_of(uuid, text, uuid)
from public, anon, authenticated;

revoke all on function
  kashcare.confirm_consent(uuid, kashcare.consent_method),
  kashcare.revoke_consent(uuid, text),
  kashcare.list_client_consents(uuid),
  kashcare.list_audit_events(uuid, timestamptz, timestamptz, uuid, kashcare.audit_action, text, uuid, bigint, integer, boolean)
from public, anon;

grant execute on function
  kashcare.confirm_consent(uuid, kashcare.consent_method),
  kashcare.revoke_consent(uuid, text),
  kashcare.list_client_consents(uuid),
  kashcare.list_audit_events(uuid, timestamptz, timestamptz, uuid, kashcare.audit_action, text, uuid, bigint, integer, boolean)
to authenticated, service_role;
