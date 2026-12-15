-- KashCare Phase 1, Step 2: clients, episodes and the Today dashboard.
--
-- Additive and re-runnable. Adds:
--   * reasons on audit events for status changes (archive, discharge, transfer...)
--   * client status changes only through functions (archive / discharge / reactivate)
--   * episode close, hold and transfer functions
--   * read functions for the client list, episode summaries (no clinical text)
--     and the role-aware Today dashboard
--
-- Schema note: clients.closure_summary is no longer writable by users. A
-- closure summary is clinical text and lives on the episode
-- (episodes.discharge_summary), which only the care team can read. The
-- column is left in place (not dropped) to keep this migration reversible.

-- ---------------------------------------------------------------------------
-- Small helpers
-- ---------------------------------------------------------------------------
create or replace function kashcare_private.ist_today()
returns date
language sql stable set search_path = ''
as $$
  select (now() at time zone 'Asia/Kolkata')::date
$$;

-- Attach a reason to the audit events written by the rest of this transaction.
create or replace function kashcare_private.set_reason(p_reason text)
returns void
language sql volatile set search_path = ''
as $$
  select set_config('kashcare.reason', coalesce(left(btrim(p_reason), 500), ''), true)
$$;

create or replace function kashcare_private.require_reason(p_reason text)
returns text
language plpgsql immutable set search_path = ''
as $$
begin
  if p_reason is null or char_length(btrim(p_reason)) < 3 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  return left(btrim(p_reason), 500);
end
$$;

create or replace function kashcare_private.display_name(p_first text, p_last text, p_preferred text)
returns text
language sql immutable set search_path = ''
as $$
  select btrim(concat_ws(' ', coalesce(nullif(btrim(p_preferred), ''), p_first), p_last))
$$;

-- Hours after a session ends before an unsigned note counts as overdue.
create or replace function kashcare_private.note_overdue_after()
returns interval
language sql immutable set search_path = ''
as $$
  select interval '48 hours'
$$;

-- ---------------------------------------------------------------------------
-- Audit trigger: also records a reason set with kashcare_private.set_reason()
-- ---------------------------------------------------------------------------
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
  v_reason text := nullif(current_setting('kashcare.reason', true), '');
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
      v_reason := coalesce(v_new ->> 'delete_reason', v_reason);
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

-- ---------------------------------------------------------------------------
-- Episodes can only be opened for active clients
-- ---------------------------------------------------------------------------
create or replace function kashcare_private.guard_episodes()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (new.client_id <> old.client_id or new.tenant_id <> old.tenant_id) then
    raise exception 'an episode cannot move to another client' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' and not exists (
    select 1 from kashcare.clients c
    where c.tenant_id = new.tenant_id and c.id = new.client_id and c.status = 'active' and c.deleted_at is null
  ) then
    raise exception 'client_not_active: reactivate the client before opening an episode' using errcode = '23514';
  end if;
  if (tg_op = 'INSERT' or new.primary_clinician_id is distinct from old.primary_clinician_id)
     and not kashcare_private.is_active_clinician(new.tenant_id, new.primary_clinician_id) then
    raise exception 'primary clinician must be an active clinician in this practice' using errcode = '23514';
  end if;
  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- Client status changes go through functions (so they carry a reason)
-- ---------------------------------------------------------------------------
revoke update (status, archived_at, discharged_at, closure_summary) on kashcare.clients from authenticated;
revoke insert (status) on kashcare.clients from authenticated;

create or replace function kashcare_private.client_has_active_episodes(p_tenant uuid, p_client uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from kashcare.episodes e
    where e.tenant_id = p_tenant and e.client_id = p_client
      and e.deleted_at is null and e.status <> 'closed'
  )
$$;

-- Archive: the client is no longer being seen (administrative). Front office
-- or the client's primary clinician. Open episodes must be closed first.
create or replace function kashcare.archive_client(p_client uuid, p_reason text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := kashcare_private.require_user();
  v_client kashcare.clients;
  v_reason text := kashcare_private.require_reason(p_reason);
begin
  select * into v_client from kashcare.clients c where c.id = p_client and c.deleted_at is null for update;
  if not found or not (
    kashcare_private.is_front_office(v_client.tenant_id)
    or (kashcare_private.is_clinician(v_client.tenant_id) and v_client.primary_clinician_id = v_user)
  ) then
    raise exception 'not_found_or_forbidden' using errcode = '42501';
  end if;
  if v_client.status = 'archived' then
    raise exception 'client_already_archived' using errcode = '22023';
  end if;
  if kashcare_private.client_has_active_episodes(v_client.tenant_id, v_client.id) then
    raise exception 'close_episodes_first' using errcode = '23514';
  end if;

  perform kashcare_private.set_reason(v_reason);
  update kashcare.clients set status = 'archived', archived_at = now() where id = v_client.id;
  perform kashcare_private.set_reason(null);
end
$$;

-- Discharge: the care team has ended treatment (clinical). Every episode must
-- be closed with its discharge summary first.
create or replace function kashcare.discharge_client(p_client uuid, p_reason text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_client kashcare.clients;
  v_reason text := kashcare_private.require_reason(p_reason);
begin
  perform kashcare_private.require_user();
  select * into v_client from kashcare.clients c where c.id = p_client and c.deleted_at is null for update;
  if not found or not kashcare_private.on_care_team(v_client.tenant_id, v_client.id) then
    raise exception 'not_found_or_forbidden' using errcode = '42501';
  end if;
  if v_client.status = 'discharged' then
    raise exception 'client_already_discharged' using errcode = '22023';
  end if;
  if kashcare_private.client_has_active_episodes(v_client.tenant_id, v_client.id) then
    raise exception 'close_episodes_first' using errcode = '23514';
  end if;

  perform kashcare_private.set_reason(v_reason);
  update kashcare.clients set status = 'discharged', discharged_at = now() where id = v_client.id;
  perform kashcare_private.set_reason(null);
end
$$;

create or replace function kashcare.reactivate_client(p_client uuid, p_reason text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_client kashcare.clients;
  v_reason text := kashcare_private.require_reason(p_reason);
begin
  perform kashcare_private.require_user();
  select * into v_client from kashcare.clients c where c.id = p_client and c.deleted_at is null for update;
  if not found or not kashcare_private.can_see_client(v_client.tenant_id, v_client.id, v_client.primary_clinician_id) then
    raise exception 'not_found_or_forbidden' using errcode = '42501';
  end if;
  if v_client.status = 'active' then
    raise exception 'client_already_active' using errcode = '22023';
  end if;

  perform kashcare_private.set_reason(v_reason);
  update kashcare.clients
     set status = 'active', archived_at = null, discharged_at = null
   where id = v_client.id;
  perform kashcare_private.set_reason(null);
end
$$;

-- ---------------------------------------------------------------------------
-- Episodes: close, hold, transfer
-- ---------------------------------------------------------------------------
create or replace function kashcare.close_episode(p_episode uuid, p_discharge_summary text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_episode kashcare.episodes;
begin
  perform kashcare_private.require_user();
  select * into v_episode from kashcare.episodes e where e.id = p_episode and e.deleted_at is null for update;
  if not found or not kashcare_private.can_see_episode(v_episode.tenant_id, v_episode.id, v_episode.primary_clinician_id) then
    raise exception 'not_found_or_forbidden' using errcode = '42501';
  end if;
  if v_episode.status = 'closed' then
    raise exception 'episode_already_closed' using errcode = '22023';
  end if;
  if p_discharge_summary is null or char_length(btrim(p_discharge_summary)) < 10 then
    raise exception 'discharge_summary_required' using errcode = '22023';
  end if;

  update kashcare.episodes
     set status = 'closed',
         closed_at = now(),
         end_date = greatest(v_episode.start_date, kashcare_private.ist_today()),
         discharge_summary = btrim(p_discharge_summary)
   where id = v_episode.id;
end
$$;

create or replace function kashcare.set_episode_on_hold(p_episode uuid, p_on_hold boolean, p_reason text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_episode kashcare.episodes;
  v_reason text := kashcare_private.require_reason(p_reason);
begin
  perform kashcare_private.require_user();
  select * into v_episode from kashcare.episodes e where e.id = p_episode and e.deleted_at is null for update;
  if not found or not kashcare_private.can_see_episode(v_episode.tenant_id, v_episode.id, v_episode.primary_clinician_id) then
    raise exception 'not_found_or_forbidden' using errcode = '42501';
  end if;
  if v_episode.status = 'closed' then
    raise exception 'episode_already_closed' using errcode = '22023';
  end if;

  perform kashcare_private.set_reason(v_reason);
  update kashcare.episodes
     set status = case when p_on_hold then 'on_hold'::kashcare.episode_status else 'open'::kashcare.episode_status end
   where id = v_episode.id;
  perform kashcare_private.set_reason(null);
end
$$;

-- Hands an episode to another clinician. The previous clinician's assignment
-- is closed (kept as history), the new one opened, and the client's primary
-- clinician follows if it was the same person. The previous clinician keeps
-- read access only to the notes they wrote themselves.
create or replace function kashcare.transfer_episode(p_episode uuid, p_to_clinician uuid, p_reason text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := kashcare_private.require_user();
  v_episode kashcare.episodes;
  v_reason text := kashcare_private.require_reason(p_reason);
begin
  select * into v_episode from kashcare.episodes e where e.id = p_episode and e.deleted_at is null for update;
  if not found or not (
    kashcare_private.is_admin(v_episode.tenant_id)
    or (kashcare_private.is_clinician(v_episode.tenant_id) and v_episode.primary_clinician_id = v_user)
  ) then
    raise exception 'not_found_or_forbidden' using errcode = '42501';
  end if;
  if v_episode.status = 'closed' then
    raise exception 'episode_already_closed' using errcode = '22023';
  end if;
  if p_to_clinician = v_episode.primary_clinician_id then
    raise exception 'already_primary_clinician' using errcode = '22023';
  end if;
  if p_to_clinician is null or not kashcare_private.is_active_clinician(v_episode.tenant_id, p_to_clinician) then
    raise exception 'transfer_target_invalid' using errcode = '23514';
  end if;

  perform kashcare_private.set_reason(v_reason);

  update kashcare.episode_assignments
     set assigned_to = now()
   where tenant_id = v_episode.tenant_id
     and episode_id = v_episode.id
     and clinician_id = v_episode.primary_clinician_id
     and assigned_to is null;

  if not exists (
    select 1 from kashcare.episode_assignments a
    where a.episode_id = v_episode.id and a.clinician_id = p_to_clinician and a.assigned_to is null
  ) then
    insert into kashcare.episode_assignments (tenant_id, episode_id, clinician_id, reason, created_by)
    values (v_episode.tenant_id, v_episode.id, p_to_clinician, v_reason, v_user);
  end if;

  update kashcare.episodes set primary_clinician_id = p_to_clinician where id = v_episode.id;

  update kashcare.clients
     set primary_clinician_id = p_to_clinician
   where tenant_id = v_episode.tenant_id
     and id = v_episode.client_id
     and primary_clinician_id = v_episode.primary_clinician_id;

  perform kashcare_private.log_event(v_episode.tenant_id, 'transfer', 'episodes', v_episode.id, v_reason);
  perform kashcare_private.set_reason(null);
end
$$;

-- ---------------------------------------------------------------------------
-- Reads
-- ---------------------------------------------------------------------------

-- Client list with search and filters. Runs as the caller, so RLS decides
-- which clients (and which sessions and consents) are visible.
create or replace function kashcare.list_clients(
  p_tenant uuid,
  p_search text default null,
  p_status kashcare.client_status default null,
  p_clinician uuid default null,
  p_limit integer default 200
)
returns table (
  id uuid,
  client_code text,
  display_name text,
  first_name text,
  last_name text,
  status kashcare.client_status,
  primary_clinician_id uuid,
  primary_clinician_name text,
  phone text,
  preferred_language text,
  next_session_at timestamptz,
  last_session_at timestamptz,
  therapy_consent kashcare.consent_status,
  created_at timestamptz
)
language sql stable security invoker set search_path = ''
as $$
  select
    c.id,
    c.client_code,
    kashcare_private.display_name(c.first_name, c.last_name, c.preferred_name),
    c.first_name,
    c.last_name,
    c.status,
    c.primary_clinician_id,
    p.full_name,
    c.phone,
    c.preferred_language,
    (select min(s.starts_at)
       from kashcare.session_participants sp
       join kashcare.sessions s on s.id = sp.session_id
      where sp.client_id = c.id and s.starts_at >= now() and s.status = 'scheduled'),
    (select max(s.starts_at)
       from kashcare.session_participants sp
       join kashcare.sessions s on s.id = sp.session_id
      where sp.client_id = c.id and s.starts_at < now() and s.status in ('scheduled', 'completed')),
    (select cs.status
       from kashcare.consents cs
      where cs.client_id = c.id and cs.type = 'therapy'
      order by (cs.status = 'granted') desc, cs.created_at desc
      limit 1),
    c.created_at
  from kashcare.clients c
  left join kashcare.profiles p on p.id = c.primary_clinician_id
  where c.tenant_id = p_tenant
    and c.deleted_at is null
    and (p_status is null or c.status = p_status)
    and (p_clinician is null or c.primary_clinician_id = p_clinician)
    and (
      p_search is null or btrim(p_search) = ''
      or concat_ws(' ', c.first_name, c.last_name, c.preferred_name, c.client_code, c.phone, c.email)
         ilike '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%'
    )
  order by lower(c.first_name), lower(coalesce(c.last_name, ''))
  limit least(greatest(coalesce(p_limit, 200), 1), 500)
$$;

-- Episode summaries for a client's profile. Anyone who can see the client
-- gets dates, status and clinician; never presenting concerns or summaries.
create or replace function kashcare.client_episode_summaries(p_client uuid)
returns table (
  id uuid,
  status kashcare.episode_status,
  start_date date,
  end_date date,
  primary_clinician_id uuid,
  primary_clinician_name text,
  unsigned_notes integer,
  can_open boolean
)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_client kashcare.clients;
begin
  perform kashcare_private.require_user();
  select * into v_client from kashcare.clients c where c.id = p_client and c.deleted_at is null;
  if not found or not kashcare_private.can_see_client(v_client.tenant_id, v_client.id, v_client.primary_clinician_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  return query
  select
    e.id,
    e.status,
    e.start_date,
    e.end_date,
    e.primary_clinician_id,
    p.full_name,
    (select count(*)::integer from kashcare.notes n
      where n.episode_id = e.id and n.status = 'draft' and n.deleted_at is null),
    kashcare_private.can_see_episode(e.tenant_id, e.id, e.primary_clinician_id)
  from kashcare.episodes e
  left join kashcare.profiles p on p.id = e.primary_clinician_id
  where e.tenant_id = v_client.tenant_id and e.client_id = v_client.id and e.deleted_at is null
  order by (e.status = 'closed'), e.start_date desc, e.created_at desc;
end
$$;

-- Who has been responsible for an episode, oldest first.
create or replace function kashcare.list_episode_assignments(p_episode uuid)
returns table (
  id uuid,
  clinician_id uuid,
  clinician_name text,
  assigned_from timestamptz,
  assigned_to timestamptz,
  reason text
)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_episode kashcare.episodes;
begin
  perform kashcare_private.require_user();
  select * into v_episode from kashcare.episodes e where e.id = p_episode and e.deleted_at is null;
  if not found or not (
    kashcare_private.can_see_episode(v_episode.tenant_id, v_episode.id, v_episode.primary_clinician_id)
    or kashcare_private.is_admin(v_episode.tenant_id)
  ) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  return query
  select a.id, a.clinician_id, p.full_name, a.assigned_from, a.assigned_to, a.reason
  from kashcare.episode_assignments a
  left join kashcare.profiles p on p.id = a.clinician_id
  where a.tenant_id = v_episode.tenant_id and a.episode_id = v_episode.id
  order by a.assigned_from, a.created_at;
end
$$;

-- ---------------------------------------------------------------------------
-- Today dashboard (role-aware; metadata only, never clinical text)
-- ---------------------------------------------------------------------------

-- Sessions on a given day (default: today in India). Front office sees the
-- whole practice; clinicians see their own sessions and their care team's.
create or replace function kashcare.today_sessions(p_tenant uuid, p_day date default null)
returns table (
  session_id uuid,
  starts_at timestamptz,
  ends_at timestamptz,
  kind kashcare.session_kind,
  mode kashcare.session_mode,
  status kashcare.session_status,
  clinician_id uuid,
  clinician_name text,
  client_id uuid,
  client_name text,
  episode_id uuid,
  note_status text
)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_day date := coalesce(p_day, kashcare_private.ist_today());
  v_front boolean := kashcare_private.is_front_office(p_tenant);
begin
  perform kashcare_private.require_user();
  if not kashcare_private.is_staff(p_tenant) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return query
  select
    s.id,
    s.starts_at,
    s.ends_at,
    s.kind,
    s.mode,
    s.status,
    s.clinician_id,
    cp.full_name,
    c.id,
    kashcare_private.display_name(c.first_name, c.last_name, c.preferred_name),
    sp.episode_id,
    (select case when bool_or(n.status = 'signed') then 'signed' when count(*) > 0 then 'draft' end
       from kashcare.notes n
      where n.tenant_id = s.tenant_id and n.session_id = s.id and n.client_id = c.id and n.deleted_at is null)
  from kashcare.sessions s
  join kashcare.session_participants sp on sp.session_id = s.id and sp.tenant_id = s.tenant_id
  join kashcare.clients c on c.id = sp.client_id and c.tenant_id = s.tenant_id
  left join kashcare.profiles cp on cp.id = s.clinician_id
  where s.tenant_id = p_tenant
    and (s.starts_at at time zone 'Asia/Kolkata')::date = v_day
    and s.status <> 'rescheduled'
    and c.deleted_at is null
    and (v_front or s.clinician_id = auth.uid() or kashcare_private.on_care_team(p_tenant, c.id))
  order by s.starts_at, cp.full_name;
end
$$;

-- The signed-in clinician's notes to finish: drafts, plus past sessions in the
-- last 30 days that have no note yet. Overdue after note_overdue_after().
create or replace function kashcare.note_queue(p_tenant uuid)
returns table (
  note_id uuid,
  session_id uuid,
  session_at timestamptz,
  client_id uuid,
  client_name text,
  episode_id uuid,
  template kashcare.note_template,
  state text,
  overdue boolean,
  since timestamptz
)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_user uuid := kashcare_private.require_user();
begin
  if not kashcare_private.is_clinician(p_tenant) then
    return;
  end if;

  return query
  select * from (
    select
      n.id,
      n.session_id,
      s.starts_at,
      c.id,
      kashcare_private.display_name(c.first_name, c.last_name, c.preferred_name),
      n.episode_id,
      n.template,
      'draft'::text,
      coalesce(s.ends_at, n.created_at) < now() - kashcare_private.note_overdue_after(),
      coalesce(s.ends_at, n.created_at)
    from kashcare.notes n
    join kashcare.clients c on c.id = n.client_id and c.tenant_id = n.tenant_id
    left join kashcare.sessions s on s.id = n.session_id and s.tenant_id = n.tenant_id
    where n.tenant_id = p_tenant and n.author_id = v_user
      and n.status = 'draft' and n.deleted_at is null

    union all

    select
      null::uuid,
      s.id,
      s.starts_at,
      c.id,
      kashcare_private.display_name(c.first_name, c.last_name, c.preferred_name),
      sp.episode_id,
      null::kashcare.note_template,
      'missing'::text,
      s.ends_at < now() - kashcare_private.note_overdue_after(),
      s.ends_at
    from kashcare.sessions s
    join kashcare.session_participants sp on sp.session_id = s.id and sp.tenant_id = s.tenant_id
    join kashcare.clients c on c.id = sp.client_id and c.tenant_id = s.tenant_id
    where s.tenant_id = p_tenant
      and s.clinician_id = v_user
      and s.status in ('scheduled', 'completed')
      and sp.attendance <> 'no_show' and sp.attendance <> 'cancelled'
      and s.ends_at < now()
      and s.ends_at > now() - interval '30 days'
      and c.deleted_at is null
      and not exists (
        select 1 from kashcare.notes n
        where n.tenant_id = s.tenant_id and n.session_id = s.id and n.client_id = c.id and n.deleted_at is null
      )
  ) q
  order by 9 desc, 10;
end
$$;

-- Practice-wide note backlog per clinician, for owners and clinic admins.
-- Counts only.
create or replace function kashcare.note_backlog(p_tenant uuid)
returns table (
  clinician_id uuid,
  clinician_name text,
  unsigned integer,
  overdue integer,
  missing integer
)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  perform kashcare_private.require_user();
  if not kashcare_private.is_admin(p_tenant) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return query
  with clinicians as (
    select m.user_id, p.full_name
    from kashcare.tenant_memberships m
    left join kashcare.profiles p on p.id = m.user_id
    where m.tenant_id = p_tenant and m.status = 'active' and 'clinician' = any (m.roles)
  )
  select
    k.user_id,
    k.full_name,
    (select count(*)::integer from kashcare.notes n
      where n.tenant_id = p_tenant and n.author_id = k.user_id and n.status = 'draft' and n.deleted_at is null),
    (select count(*)::integer from kashcare.notes n
      left join kashcare.sessions s on s.id = n.session_id
      where n.tenant_id = p_tenant and n.author_id = k.user_id and n.status = 'draft' and n.deleted_at is null
        and coalesce(s.ends_at, n.created_at) < now() - kashcare_private.note_overdue_after()),
    (select count(*)::integer
       from kashcare.sessions s
       join kashcare.session_participants sp on sp.session_id = s.id
      where s.tenant_id = p_tenant and s.clinician_id = k.user_id
        and s.status in ('scheduled', 'completed')
        and sp.attendance not in ('no_show', 'cancelled')
        and s.ends_at < now() and s.ends_at > now() - interval '30 days'
        and not exists (
          select 1 from kashcare.notes n
          where n.session_id = s.id and n.client_id = sp.client_id and n.deleted_at is null))
  from clinicians k
  order by k.full_name;
end
$$;

-- Active clients missing a granted therapy or data-processing consent.
-- Runs as the caller: clinicians see their care team, front office everyone.
create or replace function kashcare.consent_gaps(p_tenant uuid)
returns table (
  client_id uuid,
  client_name text,
  primary_clinician_id uuid,
  missing kashcare.consent_type[]
)
language sql stable security invoker set search_path = ''
as $$
  select * from (
    select
      c.id,
      kashcare_private.display_name(c.first_name, c.last_name, c.preferred_name),
      c.primary_clinician_id,
      array(
        select t
        from unnest(array['therapy', 'data_processing']::kashcare.consent_type[]) as t
        where not exists (
          select 1 from kashcare.consents cs
          where cs.client_id = c.id and cs.type = t and cs.status = 'granted'
        )
      ) as missing
    from kashcare.clients c
    where c.tenant_id = p_tenant and c.deleted_at is null and c.status = 'active'
  ) q
  where cardinality(q.missing) > 0
  order by 2
$$;

-- Active clients with an episode in progress but no upcoming session.
create or replace function kashcare.follow_ups(p_tenant uuid)
returns table (
  client_id uuid,
  client_name text,
  primary_clinician_id uuid,
  primary_clinician_name text,
  last_session_at timestamptz
)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  perform kashcare_private.require_user();
  if not kashcare_private.is_staff(p_tenant) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return query
  select
    c.id,
    kashcare_private.display_name(c.first_name, c.last_name, c.preferred_name),
    c.primary_clinician_id,
    p.full_name,
    (select max(s.starts_at)
       from kashcare.session_participants sp
       join kashcare.sessions s on s.id = sp.session_id
      where sp.client_id = c.id and s.starts_at < now() and s.status in ('scheduled', 'completed'))
  from kashcare.clients c
  left join kashcare.profiles p on p.id = c.primary_clinician_id
  where c.tenant_id = p_tenant
    and c.deleted_at is null
    and c.status = 'active'
    and kashcare_private.can_see_client(c.tenant_id, c.id, c.primary_clinician_id)
    and exists (
      select 1 from kashcare.episodes e
      where e.tenant_id = c.tenant_id and e.client_id = c.id and e.status = 'open' and e.deleted_at is null
    )
    and not exists (
      select 1 from kashcare.session_participants sp
      join kashcare.sessions s on s.id = sp.session_id
      where sp.client_id = c.id and s.starts_at >= now() and s.status = 'scheduled'
    )
  order by 5 nulls first, 2;
end
$$;

-- Issued invoices past their due date, with what has been paid. Runs as the
-- caller: billing roles see all, clinicians their care team's.
create or replace function kashcare.overdue_invoices(p_tenant uuid)
returns table (
  invoice_id uuid,
  number text,
  client_id uuid,
  client_name text,
  total_paise integer,
  paid_paise integer,
  due_on date,
  days_overdue integer
)
language sql stable security invoker set search_path = ''
as $$
  select
    i.id,
    i.number,
    c.id,
    kashcare_private.display_name(c.first_name, c.last_name, c.preferred_name),
    i.total_paise,
    coalesce((select sum(p.amount_paise)::integer from kashcare.payments p
               where p.invoice_id = i.id and p.status = 'succeeded'), 0),
    i.due_on,
    (kashcare_private.ist_today() - i.due_on)::integer
  from kashcare.invoices i
  join kashcare.clients c on c.id = i.client_id and c.tenant_id = i.tenant_id
  where i.tenant_id = p_tenant
    and i.status in ('issued', 'partially_paid')
    and i.due_on is not null
    and i.due_on < kashcare_private.ist_today()
  order by i.due_on
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke all on function
  kashcare_private.ist_today(),
  kashcare_private.set_reason(text),
  kashcare_private.require_reason(text),
  kashcare_private.display_name(text, text, text),
  kashcare_private.note_overdue_after(),
  kashcare_private.client_has_active_episodes(uuid, uuid)
from public, anon, authenticated;

-- Used inside invoker functions, so the caller needs execute.
grant execute on function
  kashcare_private.ist_today(),
  kashcare_private.display_name(text, text, text)
to authenticated;

revoke all on function
  kashcare.archive_client(uuid, text),
  kashcare.discharge_client(uuid, text),
  kashcare.reactivate_client(uuid, text),
  kashcare.close_episode(uuid, text),
  kashcare.set_episode_on_hold(uuid, boolean, text),
  kashcare.transfer_episode(uuid, uuid, text),
  kashcare.list_clients(uuid, text, kashcare.client_status, uuid, integer),
  kashcare.client_episode_summaries(uuid),
  kashcare.list_episode_assignments(uuid),
  kashcare.today_sessions(uuid, date),
  kashcare.note_queue(uuid),
  kashcare.note_backlog(uuid),
  kashcare.consent_gaps(uuid),
  kashcare.follow_ups(uuid),
  kashcare.overdue_invoices(uuid)
from public, anon;

grant execute on function
  kashcare.archive_client(uuid, text),
  kashcare.discharge_client(uuid, text),
  kashcare.reactivate_client(uuid, text),
  kashcare.close_episode(uuid, text),
  kashcare.set_episode_on_hold(uuid, boolean, text),
  kashcare.transfer_episode(uuid, uuid, text),
  kashcare.list_clients(uuid, text, kashcare.client_status, uuid, integer),
  kashcare.client_episode_summaries(uuid),
  kashcare.list_episode_assignments(uuid),
  kashcare.today_sessions(uuid, date),
  kashcare.note_queue(uuid),
  kashcare.note_backlog(uuid),
  kashcare.consent_gaps(uuid),
  kashcare.follow_ups(uuid),
  kashcare.overdue_invoices(uuid)
to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Guardians: create and link in one step (runs as the caller, so the RLS
-- rules for guardians and client_guardians both apply, atomically)
-- ---------------------------------------------------------------------------
create or replace function kashcare.add_client_guardian(
  p_client uuid,
  p_full_name text,
  p_relationship text,
  p_phone text default null,
  p_email text default null,
  p_has_legal_authority boolean default false
)
returns uuid
language plpgsql volatile security invoker set search_path = ''
as $$
declare
  v_tenant uuid;
  v_guardian uuid := gen_random_uuid();
begin
  select c.tenant_id into v_tenant from kashcare.clients c where c.id = p_client;
  if v_tenant is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  insert into kashcare.guardians (id, tenant_id, full_name, phone, email)
  values (v_guardian, v_tenant, btrim(p_full_name), nullif(btrim(p_phone), ''), nullif(lower(btrim(p_email)), ''));

  insert into kashcare.client_guardians (tenant_id, client_id, guardian_id, relationship, has_legal_authority)
  values (v_tenant, p_client, v_guardian, btrim(p_relationship), coalesce(p_has_legal_authority, false));

  return v_guardian;
end
$$;

revoke all on function kashcare.add_client_guardian(uuid, text, text, text, text, boolean) from public, anon;
grant execute on function kashcare.add_client_guardian(uuid, text, text, text, text, boolean) to authenticated, service_role;
