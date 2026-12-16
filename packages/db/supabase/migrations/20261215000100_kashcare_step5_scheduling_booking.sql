-- KashCare Phase 1, Step 5: scheduling and public booking.
--
-- Adds (all additive; no enum changes, no column drops):
--   * availability_rules, time_off           weekly hours and leave per clinician
--   * booking_pages                          public booking page per practice and per clinician
--   * booking_requests                       requests from the public page; staff confirm or decline
--   * waitlist_entries                       clients waiting for a slot
--   * sessions.rescheduled_from              links a rescheduled session to the one it replaced
--   * overlap guard                          a clinician can't hold two live sessions at once
--   * functions for scheduling (recurring and group), rescheduling, cancelling,
--     outcomes, the calendar, availability and booking requests
--   * schema kashcare_booking                the ONLY thing anon can reach: three
--     functions (page, slots, request) plus cancel-by-reference. No tables.
--
-- Times are stored in UTC (timestamptz). Weekly availability is wall-clock
-- time in Asia/Kolkata.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
alter table kashcare.sessions add column if not exists rescheduled_from uuid;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'sessions_rescheduled_from_fkey') then
    alter table kashcare.sessions
      add constraint sessions_rescheduled_from_fkey
      foreign key (tenant_id, rescheduled_from) references kashcare.sessions (tenant_id, id) on delete restrict;
  end if;
end
$$;
create index if not exists sessions_series_idx on kashcare.sessions (tenant_id, series_id) where series_id is not null;

create table if not exists kashcare.availability_rules (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references kashcare.tenants (id) on delete restrict,
  clinician_id uuid not null references kashcare.profiles (id) on delete restrict,
  weekday smallint not null check (weekday between 1 and 7), -- ISO: 1 = Monday
  start_time time not null,
  end_time time not null,
  modes kashcare.session_mode[] not null default array['in_person', 'video']::kashcare.session_mode[]
    check (cardinality(modes) between 1 and 3),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  check (end_time > start_time)
);
create index if not exists availability_clinician_idx on kashcare.availability_rules (tenant_id, clinician_id, weekday);

create table if not exists kashcare.time_off (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references kashcare.tenants (id) on delete restrict,
  clinician_id uuid not null references kashcare.profiles (id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  label text check (label is null or char_length(label) <= 80),
  created_by uuid default auth.uid() references kashcare.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  check (ends_at > starts_at),
  check (ends_at - starts_at <= interval '366 days')
);
create index if not exists time_off_clinician_idx on kashcare.time_off (tenant_id, clinician_id, starts_at);

-- One practice page (clinician_id null) and one page per clinician.
create table if not exists kashcare.booking_pages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references kashcare.tenants (id) on delete restrict,
  clinician_id uuid references kashcare.profiles (id) on delete restrict,
  slug text check (slug is null or slug ~ '^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$'),
  enabled boolean not null default false,
  intro text check (intro is null or char_length(intro) <= 600),
  session_minutes integer not null default 50 check (session_minutes between 15 and 240),
  buffer_minutes integer not null default 10 check (buffer_minutes between 0 and 120),
  modes kashcare.session_mode[] not null default array['in_person', 'video']::kashcare.session_mode[]
    check (cardinality(modes) between 1 and 3),
  min_notice_hours integer not null default 12 check (min_notice_hours between 0 and 336),
  max_days_ahead integer not null default 30 check (max_days_ahead between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  check ((clinician_id is null) = (slug is null))
);
create unique index if not exists booking_pages_one_practice on kashcare.booking_pages (tenant_id) where clinician_id is null;
create unique index if not exists booking_pages_one_per_clinician on kashcare.booking_pages (tenant_id, clinician_id) where clinician_id is not null;
create unique index if not exists booking_pages_slug on kashcare.booking_pages (tenant_id, slug) where slug is not null;

-- A request from the public page. It holds the slot until staff confirm
-- (creating the client if needed, and the session) or decline it. Holds
-- only contact details: the public form never asks about the reason for care.
create table if not exists kashcare.booking_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references kashcare.tenants (id) on delete restrict,
  page_id uuid not null,
  clinician_id uuid not null references kashcare.profiles (id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  mode kashcare.session_mode not null,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  phone text not null check (phone ~ '^\+?[0-9]{8,15}$'),
  email text check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  for_whom text not null default 'self' check (for_whom in ('self', 'child', 'other')),
  reference text not null unique check (reference ~ '^BK-[0-9A-Z]{6}$'),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'declined', 'cancelled')),
  client_id uuid,
  session_id uuid,
  decided_by uuid references kashcare.profiles (id) on delete set null,
  decided_at timestamptz,
  decline_reason text check (decline_reason is null or char_length(decline_reason) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  check (ends_at > starts_at),
  foreign key (tenant_id, page_id) references kashcare.booking_pages (tenant_id, id) on delete restrict,
  foreign key (tenant_id, client_id) references kashcare.clients (tenant_id, id) on delete restrict,
  foreign key (tenant_id, session_id) references kashcare.sessions (tenant_id, id) on delete restrict
);
create index if not exists booking_requests_pending_idx on kashcare.booking_requests (tenant_id, clinician_id, starts_at) where status = 'pending';
create index if not exists booking_requests_tenant_idx on kashcare.booking_requests (tenant_id, status, created_at desc);

create table if not exists kashcare.waitlist_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references kashcare.tenants (id) on delete restrict,
  client_id uuid not null,
  clinician_id uuid references kashcare.profiles (id) on delete restrict, -- null: anyone
  preferred_days smallint[] not null default '{}' check (preferred_days <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]),
  preferred_times text not null default 'any' check (preferred_times in ('any', 'morning', 'afternoon', 'evening')),
  mode kashcare.session_mode,
  note text check (note is null or char_length(note) <= 200), -- scheduling only, never clinical
  status text not null default 'waiting' check (status in ('waiting', 'offered', 'booked', 'removed')),
  offered_at timestamptz,
  closed_at timestamptz,
  close_reason text check (close_reason is null or char_length(close_reason) <= 500),
  session_id uuid,
  created_by uuid default auth.uid() references kashcare.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, client_id) references kashcare.clients (tenant_id, id) on delete restrict,
  foreign key (tenant_id, session_id) references kashcare.sessions (tenant_id, id) on delete restrict
);
create index if not exists waitlist_tenant_idx on kashcare.waitlist_entries (tenant_id, status, created_at);
create unique index if not exists waitlist_one_open_per_client
  on kashcare.waitlist_entries (tenant_id, client_id) where status in ('waiting', 'offered');

-- ---------------------------------------------------------------------------
-- Guards
-- ---------------------------------------------------------------------------

-- Serialises scheduling for one clinician inside the current transaction.
create or replace function kashcare_private.lock_clinician(p_clinician uuid)
returns void
language sql volatile set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended('kashcare-clinician:' || p_clinician::text, 0))
$$;

-- A scheduled session may not overlap another live session of the same
-- clinician, nor a pending booking request.
create or replace function kashcare_private.guard_session_overlap()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_clash timestamptz;
begin
  if new.status <> 'scheduled' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'scheduled' and new.starts_at = old.starts_at
     and new.ends_at = old.ends_at and new.clinician_id = old.clinician_id then
    return new;
  end if;

  perform kashcare_private.lock_clinician(new.clinician_id);

  select s.starts_at into v_clash
    from kashcare.sessions s
   where s.tenant_id = new.tenant_id and s.clinician_id = new.clinician_id and s.id <> new.id
     and s.status in ('scheduled', 'completed')
     and s.starts_at < new.ends_at and s.ends_at > new.starts_at
   order by s.starts_at
   limit 1;
  if found then
    raise exception 'clinician_busy: %', to_char(v_clash at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI')
      using errcode = '23P01';
  end if;

  select r.starts_at into v_clash
    from kashcare.booking_requests r
   where r.tenant_id = new.tenant_id and r.clinician_id = new.clinician_id and r.status = 'pending'
     and r.starts_at < new.ends_at and r.ends_at > new.starts_at
   limit 1;
  if found then
    raise exception 'slot_requested: %', to_char(v_clash at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI')
      using errcode = '23P01';
  end if;
  return new;
end
$$;

drop trigger if exists guard_session_overlap on kashcare.sessions;
create trigger guard_session_overlap before insert or update on kashcare.sessions
  for each row execute function kashcare_private.guard_session_overlap();

-- An individual session has exactly one client.
create or replace function kashcare_private.guard_participants()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (
    select 1 from kashcare.sessions s
     where s.tenant_id = new.tenant_id and s.id = new.session_id and s.kind = 'individual'
  ) and exists (
    select 1 from kashcare.session_participants p
     where p.tenant_id = new.tenant_id and p.session_id = new.session_id and p.id <> new.id
  ) then
    raise exception 'individual_session_has_client' using errcode = '23514';
  end if;
  return new;
end
$$;

drop trigger if exists guard_participants on kashcare.session_participants;
create trigger guard_participants before insert on kashcare.session_participants
  for each row execute function kashcare_private.guard_participants();

-- Booking pages, availability, time off and waitlist must name active clinicians.
create or replace function kashcare_private.guard_clinician_column()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.clinician_id is not null
     and (tg_op = 'INSERT' or new.clinician_id is distinct from old.clinician_id)
     and not kashcare_private.is_active_clinician(new.tenant_id, new.clinician_id) then
    raise exception 'not_a_clinician' using errcode = '23514';
  end if;
  return new;
end
$$;

do $$
declare
  t text;
begin
  foreach t in array array['availability_rules', 'time_off', 'booking_pages', 'booking_requests', 'waitlist_entries'] loop
    execute format('drop trigger if exists guard_clinician_column on kashcare.%I', t);
    execute format('create trigger guard_clinician_column before insert or update on kashcare.%I
                      for each row execute function kashcare_private.guard_clinician_column()', t);
    execute format('drop trigger if exists touch_updated_at on kashcare.%I', t);
    execute format('create trigger touch_updated_at before update on kashcare.%I
                      for each row execute function kashcare_private.touch_updated_at()', t);
  end loop;
  -- availability and time off are logged by their functions (one event per change, not per row)
  foreach t in array array['booking_pages', 'booking_requests', 'waitlist_entries'] loop
    execute format('drop trigger if exists audit_row_change on kashcare.%I', t);
    execute format('create trigger audit_row_change after insert or update on kashcare.%I
                      for each row execute function kashcare_private.audit_row_change()', t);
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- RLS and grants (deny by default; writes mostly through functions)
-- ---------------------------------------------------------------------------
alter table kashcare.availability_rules enable row level security;
alter table kashcare.availability_rules force row level security;
alter table kashcare.time_off enable row level security;
alter table kashcare.time_off force row level security;
alter table kashcare.booking_pages enable row level security;
alter table kashcare.booking_pages force row level security;
alter table kashcare.booking_requests enable row level security;
alter table kashcare.booking_requests force row level security;
alter table kashcare.waitlist_entries enable row level security;
alter table kashcare.waitlist_entries force row level security;

revoke all on kashcare.availability_rules, kashcare.time_off, kashcare.booking_pages,
  kashcare.booking_requests, kashcare.waitlist_entries from public, anon, authenticated;
grant all on kashcare.availability_rules, kashcare.time_off, kashcare.booking_pages,
  kashcare.booking_requests, kashcare.waitlist_entries to service_role;

-- Who may manage a clinician's calendar: the clinician, or the front office.
create or replace function kashcare_private.can_manage_calendar(p_tenant uuid, p_clinician uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select kashcare_private.is_front_office(p_tenant)
      or (kashcare_private.is_clinician(p_tenant) and p_clinician = auth.uid())
$$;
grant select on kashcare.availability_rules to authenticated;
drop policy if exists availability_select on kashcare.availability_rules;
create policy availability_select on kashcare.availability_rules for select to authenticated
  using (kashcare_private.is_staff(tenant_id));

grant select on kashcare.time_off to authenticated;
grant insert (id, tenant_id, clinician_id, starts_at, ends_at, label) on kashcare.time_off to authenticated;
drop policy if exists time_off_select on kashcare.time_off;
create policy time_off_select on kashcare.time_off for select to authenticated
  using (kashcare_private.is_staff(tenant_id));
drop policy if exists time_off_insert on kashcare.time_off;
create policy time_off_insert on kashcare.time_off for insert to authenticated
  with check (kashcare_private.can_manage_calendar(tenant_id, clinician_id));

grant select on kashcare.booking_pages to authenticated;
grant insert (id, tenant_id, clinician_id, slug, enabled, intro, session_minutes, buffer_minutes, modes,
              min_notice_hours, max_days_ahead) on kashcare.booking_pages to authenticated;
grant update (slug, enabled, intro, session_minutes, buffer_minutes, modes, min_notice_hours, max_days_ahead)
  on kashcare.booking_pages to authenticated;
drop policy if exists booking_pages_select on kashcare.booking_pages;
create policy booking_pages_select on kashcare.booking_pages for select to authenticated
  using (kashcare_private.is_staff(tenant_id));
drop policy if exists booking_pages_insert on kashcare.booking_pages;
create policy booking_pages_insert on kashcare.booking_pages for insert to authenticated
  with check (kashcare_private.is_admin(tenant_id)
              or (clinician_id = auth.uid() and kashcare_private.is_clinician(tenant_id)));
drop policy if exists booking_pages_update on kashcare.booking_pages;
create policy booking_pages_update on kashcare.booking_pages for update to authenticated
  using (kashcare_private.is_admin(tenant_id)
         or (clinician_id = auth.uid() and kashcare_private.is_clinician(tenant_id)))
  with check (kashcare_private.is_admin(tenant_id)
              or (clinician_id = auth.uid() and kashcare_private.is_clinician(tenant_id)));

-- Requests: read by the front office and the clinician asked for. No direct writes.
grant select on kashcare.booking_requests to authenticated;
drop policy if exists booking_requests_select on kashcare.booking_requests;
create policy booking_requests_select on kashcare.booking_requests for select to authenticated
  using (kashcare_private.is_front_office(tenant_id)
         or (clinician_id = auth.uid() and kashcare_private.is_clinician(tenant_id)));

grant select on kashcare.waitlist_entries to authenticated;
grant insert (id, tenant_id, client_id, clinician_id, preferred_days, preferred_times, mode, note)
  on kashcare.waitlist_entries to authenticated;
grant update (clinician_id, preferred_days, preferred_times, mode, note, status, offered_at, closed_at, close_reason)
  on kashcare.waitlist_entries to authenticated;
drop policy if exists waitlist_select on kashcare.waitlist_entries;
create policy waitlist_select on kashcare.waitlist_entries for select to authenticated
  using (kashcare_private.is_front_office(tenant_id) or kashcare_private.on_care_team(tenant_id, client_id));
drop policy if exists waitlist_insert on kashcare.waitlist_entries;
create policy waitlist_insert on kashcare.waitlist_entries for insert to authenticated
  with check (kashcare_private.is_front_office(tenant_id) or kashcare_private.on_care_team(tenant_id, client_id));
drop policy if exists waitlist_update on kashcare.waitlist_entries;
create policy waitlist_update on kashcare.waitlist_entries for update to authenticated
  using (kashcare_private.is_front_office(tenant_id) or kashcare_private.on_care_team(tenant_id, client_id))
  with check (kashcare_private.is_front_office(tenant_id) or kashcare_private.on_care_team(tenant_id, client_id));

-- ---------------------------------------------------------------------------
-- Scheduling
-- ---------------------------------------------------------------------------

-- The client's open episode to attach a new session to: one led by the
-- session's clinician first, otherwise the most recent open one.
create or replace function kashcare_private.open_episode_for(p_tenant uuid, p_client uuid, p_clinician uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select e.id from kashcare.episodes e
   where e.tenant_id = p_tenant and e.client_id = p_client and e.status = 'open' and e.deleted_at is null
   order by (e.primary_clinician_id = p_clinician) desc, e.start_date desc, e.created_at desc
   limit 1
$$;

-- The caller may act on this session (front office, its clinician, or the
-- care team of one of its clients).
create or replace function kashcare_private.can_act_on_session(p_tenant uuid, p_session uuid, p_clinician uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select kashcare_private.is_front_office(p_tenant)
      or (kashcare_private.is_clinician(p_tenant) and p_clinician = auth.uid())
      or kashcare_private.session_visible_to_clinician(p_tenant, p_session)
$$;

-- Book one session, or a weekly / fortnightly series, for one client
-- (individual) or several (group). All or nothing: a clash on any date fails
-- the whole series and names the date.
create or replace function kashcare.schedule_sessions(
  p_tenant uuid,
  p_clinician uuid,
  p_starts_at timestamptz,
  p_minutes integer,
  p_mode kashcare.session_mode,
  p_clients uuid[],
  p_kind kashcare.session_kind default 'individual',
  p_repeat text default 'none',
  p_count integer default 1,
  p_location uuid default null,
  p_waitlist uuid default null
)
returns setof uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_clients uuid[] := array(select distinct unnest(coalesce(p_clients, '{}')));
  v_client uuid;
  v_series uuid;
  v_step interval;
  v_session uuid;
  v_first uuid;
  v_fee integer;
  i integer;
begin
  perform kashcare_private.require_user();
  if not kashcare_private.can_manage_calendar(p_tenant, p_clinician) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_minutes is null or p_minutes not between 15 and 240 then
    raise exception 'invalid_duration' using errcode = '22023';
  end if;
  if p_repeat not in ('none', 'weekly', 'fortnightly') or p_count is null or p_count not between 1 and 26
     or (p_repeat = 'none' and p_count <> 1) then
    raise exception 'invalid_repeat' using errcode = '22023';
  end if;
  if (p_kind = 'individual' and cardinality(v_clients) <> 1)
     or (p_kind = 'group' and cardinality(v_clients) not between 2 and 12) then
    raise exception 'group_size' using errcode = '22023';
  end if;

  foreach v_client in array v_clients loop
    if not exists (
      select 1 from kashcare.clients c
       where c.tenant_id = p_tenant and c.id = v_client and c.deleted_at is null
         and (kashcare_private.is_front_office(p_tenant) or kashcare_private.on_care_team(p_tenant, c.id))
    ) then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
    if exists (select 1 from kashcare.clients c where c.tenant_id = p_tenant and c.id = v_client and c.status <> 'active') then
      raise exception 'client_not_active' using errcode = '23514';
    end if;
  end loop;

  v_step := case p_repeat when 'fortnightly' then interval '14 days' else interval '7 days' end;
  v_series := case when p_count > 1 then gen_random_uuid() end;
  select t.default_fee_paise into v_fee from kashcare.tenants t where t.id = p_tenant;

  for i in 0 .. p_count - 1 loop
    insert into kashcare.sessions (tenant_id, clinician_id, location_id, starts_at, ends_at, kind, mode,
                                   series_id, recurrence_rule, fee_paise, created_by)
    values (p_tenant, p_clinician, p_location, p_starts_at + v_step * i,
            p_starts_at + v_step * i + make_interval(mins => p_minutes), p_kind, p_mode, v_series,
            case when v_series is not null
                 then format('FREQ=WEEKLY;INTERVAL=%s;COUNT=%s', case p_repeat when 'fortnightly' then 2 else 1 end, p_count) end,
            nullif(v_fee, 0), auth.uid())
    returning id into v_session;
    v_first := coalesce(v_first, v_session);

    foreach v_client in array v_clients loop
      insert into kashcare.session_participants (tenant_id, session_id, client_id, episode_id)
      values (p_tenant, v_session, v_client, kashcare_private.open_episode_for(p_tenant, v_client, p_clinician));
    end loop;
    return next v_session;
  end loop;

  if p_waitlist is not null then
    update kashcare.waitlist_entries w
       set status = 'booked', session_id = v_first, closed_at = now()
     where w.tenant_id = p_tenant and w.id = p_waitlist and w.client_id = any (v_clients)
       and w.status in ('waiting', 'offered');
    if not found then
      raise exception 'waitlist_entry_closed' using errcode = '23514';
    end if;
  end if;
end
$$;

-- Move a scheduled session: the old one is kept as 'rescheduled' and a new
-- one is created (same clients), so history and any invoice line stay intact.
create or replace function kashcare.reschedule_session(
  p_session uuid,
  p_starts_at timestamptz,
  p_minutes integer default null,
  p_reason text default null
)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v kashcare.sessions;
  v_new uuid;
begin
  perform kashcare_private.require_user();
  select * into v from kashcare.sessions s where s.id = p_session for update;
  if not found or not kashcare_private.can_act_on_session(v.tenant_id, v.id, v.clinician_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v.status <> 'scheduled' then
    raise exception 'session_not_scheduled' using errcode = '23514';
  end if;
  if exists (select 1 from kashcare.notes n where n.tenant_id = v.tenant_id and n.session_id = v.id and n.deleted_at is null) then
    raise exception 'session_has_notes' using errcode = '23514';
  end if;
  if p_minutes is not null and p_minutes not between 15 and 240 then
    raise exception 'invalid_duration' using errcode = '22023';
  end if;

  perform kashcare_private.set_reason(p_reason);
  update kashcare.sessions set status = 'rescheduled' where id = v.id;

  insert into kashcare.sessions (tenant_id, clinician_id, location_id, starts_at, ends_at, kind, mode,
                                 series_id, fee_paise, rescheduled_from, created_by)
  values (v.tenant_id, v.clinician_id, v.location_id, p_starts_at,
          p_starts_at + coalesce(make_interval(mins => p_minutes), v.ends_at - v.starts_at),
          v.kind, v.mode, v.series_id, v.fee_paise, v.id, auth.uid())
  returning id into v_new;

  insert into kashcare.session_participants (tenant_id, session_id, client_id, episode_id)
  select p.tenant_id, v_new, p.client_id, p.episode_id
    from kashcare.session_participants p
   where p.tenant_id = v.tenant_id and p.session_id = v.id and p.attendance <> 'cancelled';
  return v_new;
end
$$;

-- Cancel one session, or it and the rest of its series.
create or replace function kashcare.cancel_session(p_session uuid, p_reason text, p_following boolean default false)
returns integer
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v kashcare.sessions;
  v_reason text := kashcare_private.require_reason(p_reason);
  v_ids uuid[];
begin
  perform kashcare_private.require_user();
  select * into v from kashcare.sessions s where s.id = p_session for update;
  if not found or not kashcare_private.can_act_on_session(v.tenant_id, v.id, v.clinician_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v.status <> 'scheduled' then
    raise exception 'session_not_scheduled' using errcode = '23514';
  end if;

  perform kashcare_private.set_reason(v_reason);
  select array_agg(s.id) into v_ids
    from kashcare.sessions s
   where s.tenant_id = v.tenant_id and s.status = 'scheduled'
     and (s.id = v.id or (p_following and v.series_id is not null and s.series_id = v.series_id and s.starts_at >= v.starts_at));

  update kashcare.sessions s
     set status = 'cancelled', cancelled_at = now(), cancel_reason = v_reason
   where s.tenant_id = v.tenant_id and s.id = any (v_ids);
  update kashcare.session_participants p
     set attendance = 'cancelled'
   where p.tenant_id = v.tenant_id and p.session_id = any (v_ids);
  return cardinality(v_ids);
end
$$;

-- After a session has started: it happened, or the client didn't come.
create or replace function kashcare.record_session_outcome(p_session uuid, p_status kashcare.session_status)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v kashcare.sessions;
begin
  perform kashcare_private.require_user();
  if p_status not in ('completed', 'no_show') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  select * into v from kashcare.sessions s where s.id = p_session for update;
  if not found or not kashcare_private.can_act_on_session(v.tenant_id, v.id, v.clinician_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v.status not in ('scheduled', 'completed', 'no_show') then
    raise exception 'session_not_scheduled' using errcode = '23514';
  end if;
  if v.starts_at > now() then
    raise exception 'session_in_future' using errcode = '23514';
  end if;

  update kashcare.sessions set status = p_status where id = v.id;
  update kashcare.session_participants p
     set attendance = case when p_status = 'completed' then 'attended' else 'no_show' end::kashcare.attendance_status
   where p.tenant_id = v.tenant_id and p.session_id = v.id and p.attendance <> 'cancelled';
end
$$;

-- Sessions between two India dates (at most six weeks), for the calendar.
-- Front office sees the practice; clinicians see their own sessions and
-- their care team's. Names only, never clinical content.
create or replace function kashcare.list_calendar(p_tenant uuid, p_from date, p_to date, p_clinician uuid default null)
returns table (
  session_id uuid,
  starts_at timestamptz,
  ends_at timestamptz,
  kind kashcare.session_kind,
  mode kashcare.session_mode,
  status kashcare.session_status,
  clinician_id uuid,
  clinician_name text,
  series_id uuid,
  location_name text,
  cancel_reason text,
  participants jsonb
)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_front boolean := kashcare_private.is_front_office(p_tenant);
begin
  perform kashcare_private.require_user();
  if not kashcare_private.is_staff(p_tenant) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 42 then
    raise exception 'range_too_long' using errcode = '22023';
  end if;

  return query
  select
    s.id, s.starts_at, s.ends_at, s.kind, s.mode, s.status, s.clinician_id, cp.full_name, s.series_id, l.name,
    case when v_front or s.clinician_id = auth.uid() then s.cancel_reason end,
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'clientId', c.id,
          'name', kashcare_private.display_name(c.first_name, c.last_name, c.preferred_name),
          'code', c.client_code,
          'attendance', sp.attendance,
          'episodeId', sp.episode_id
        ) order by c.first_name
      ) filter (where c.id is not null and (v_front or s.clinician_id = auth.uid() or kashcare_private.on_care_team(p_tenant, c.id))),
      '[]'::jsonb
    )
  from kashcare.sessions s
  left join kashcare.session_participants sp on sp.tenant_id = s.tenant_id and sp.session_id = s.id
  left join kashcare.clients c on c.tenant_id = s.tenant_id and c.id = sp.client_id and c.deleted_at is null
  left join kashcare.profiles cp on cp.id = s.clinician_id
  left join kashcare.locations l on l.tenant_id = s.tenant_id and l.id = s.location_id
  where s.tenant_id = p_tenant
    and s.status <> 'rescheduled'
    and (s.starts_at at time zone 'Asia/Kolkata')::date between p_from and p_to
    and (p_clinician is null or s.clinician_id = p_clinician)
  group by s.id, cp.full_name, l.name
  having v_front or s.clinician_id = auth.uid() or bool_or(kashcare_private.on_care_team(p_tenant, c.id))
  order by s.starts_at, cp.full_name;
end
$$;

-- Replace a clinician's weekly hours. p_rules: [{weekday, start: "HH:MM", end: "HH:MM", modes: [...]}].
create or replace function kashcare.set_availability(p_tenant uuid, p_clinician uuid, p_rules jsonb)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform kashcare_private.require_user();
  if not kashcare_private.can_manage_calendar(p_tenant, p_clinician) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not kashcare_private.is_active_clinician(p_tenant, p_clinician) then
    raise exception 'not_a_clinician' using errcode = '23514';
  end if;
  if jsonb_typeof(p_rules) <> 'array' or jsonb_array_length(p_rules) > 50 then
    raise exception 'invalid_availability' using errcode = '22023';
  end if;

  perform kashcare_private.lock_clinician(p_clinician);
  delete from kashcare.availability_rules a where a.tenant_id = p_tenant and a.clinician_id = p_clinician;
  insert into kashcare.availability_rules (tenant_id, clinician_id, weekday, start_time, end_time, modes)
  select p_tenant, p_clinician, (r ->> 'weekday')::smallint, (r ->> 'start')::time, (r ->> 'end')::time,
         case when jsonb_typeof(r -> 'modes') = 'array' and jsonb_array_length(r -> 'modes') > 0
              then array(select distinct jsonb_array_elements_text(r -> 'modes'))::kashcare.session_mode[]
              else array['in_person', 'video']::kashcare.session_mode[] end
    from jsonb_array_elements(p_rules) r;

  if exists (
    select 1 from kashcare.availability_rules a
    join kashcare.availability_rules b
      on b.tenant_id = a.tenant_id and b.clinician_id = a.clinician_id and b.weekday = a.weekday and b.id <> a.id
     and a.start_time < b.end_time and b.start_time < a.end_time
    where a.tenant_id = p_tenant and a.clinician_id = p_clinician
  ) then
    raise exception 'availability_overlap' using errcode = '23514';
  end if;

  perform kashcare_private.log_event(p_tenant, 'update', 'availability_rules', p_clinician);
end
$$;

create or replace function kashcare.remove_time_off(p_id uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v kashcare.time_off;
begin
  perform kashcare_private.require_user();
  select * into v from kashcare.time_off t where t.id = p_id;
  if not found or not kashcare_private.can_manage_calendar(v.tenant_id, v.clinician_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  delete from kashcare.time_off where id = v.id;
  perform kashcare_private.log_event(v.tenant_id, 'delete', 'time_off', v.id);
end
$$;

create or replace function kashcare_private.log_time_off()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform kashcare_private.log_event(new.tenant_id, 'create', 'time_off', new.id);
  return new;
end
$$;
drop trigger if exists log_time_off on kashcare.time_off;
create trigger log_time_off after insert on kashcare.time_off
  for each row execute function kashcare_private.log_time_off();

-- ---------------------------------------------------------------------------
-- Booking requests (staff side)
-- ---------------------------------------------------------------------------

-- Confirm a request: link it to an existing client, or register a new one
-- from the contact details, then book the session. One transaction.
create or replace function kashcare.confirm_booking_request(p_request uuid, p_client uuid default null)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  r kashcare.booking_requests;
  v_client uuid := p_client;
  v_first text;
  v_session uuid;
begin
  perform kashcare_private.require_user();
  select * into r from kashcare.booking_requests b where b.id = p_request for update;
  if not found or not kashcare_private.can_manage_calendar(r.tenant_id, r.clinician_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if r.status <> 'pending' then
    raise exception 'request_not_pending' using errcode = '23514';
  end if;
  if r.starts_at < now() then
    raise exception 'request_in_past' using errcode = '23514';
  end if;

  if v_client is not null then
    if not exists (
      select 1 from kashcare.clients c
       where c.tenant_id = r.tenant_id and c.id = v_client and c.deleted_at is null and c.status = 'active'
         and (kashcare_private.is_front_office(r.tenant_id) or kashcare_private.on_care_team(r.tenant_id, c.id))
    ) then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
  else
    v_first := split_part(btrim(r.name), ' ', 1);
    insert into kashcare.clients (tenant_id, first_name, last_name, phone, email, primary_clinician_id, referral_source, created_by)
    values (r.tenant_id, left(v_first, 80), nullif(left(btrim(substr(btrim(r.name), char_length(v_first) + 1)), 80), ''),
            r.phone, r.email, r.clinician_id, 'Online booking', auth.uid())
    returning id into v_client;
  end if;

  update kashcare.booking_requests
     set status = 'confirmed', client_id = v_client, decided_by = auth.uid(), decided_at = now()
   where id = r.id;

  insert into kashcare.sessions (tenant_id, clinician_id, starts_at, ends_at, kind, mode, fee_paise, created_by)
  select r.tenant_id, r.clinician_id, r.starts_at, r.ends_at, 'individual', r.mode, nullif(t.default_fee_paise, 0), auth.uid()
    from kashcare.tenants t where t.id = r.tenant_id
  returning id into v_session;
  insert into kashcare.session_participants (tenant_id, session_id, client_id, episode_id)
  values (r.tenant_id, v_session, v_client, kashcare_private.open_episode_for(r.tenant_id, v_client, r.clinician_id));

  update kashcare.booking_requests set session_id = v_session where id = r.id;
  return v_session;
end
$$;

create or replace function kashcare.decline_booking_request(p_request uuid, p_reason text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  r kashcare.booking_requests;
  v_reason text := kashcare_private.require_reason(p_reason);
begin
  perform kashcare_private.require_user();
  select * into r from kashcare.booking_requests b where b.id = p_request for update;
  if not found or not kashcare_private.can_manage_calendar(r.tenant_id, r.clinician_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if r.status <> 'pending' then
    raise exception 'request_not_pending' using errcode = '23514';
  end if;
  perform kashcare_private.set_reason(v_reason);
  update kashcare.booking_requests
     set status = 'declined', decline_reason = v_reason, decided_by = auth.uid(), decided_at = now()
   where id = r.id;
end
$$;

-- ---------------------------------------------------------------------------
-- Open slots (shared by the public page)
-- ---------------------------------------------------------------------------
create or replace function kashcare_private.open_slots(p_page uuid, p_from date, p_to date)
returns table (starts_at timestamptz, ends_at timestamptz, modes kashcare.session_mode[])
language sql stable security definer set search_path = ''
as $$
  with page as (
    select bp.* from kashcare.booking_pages bp
     where bp.id = p_page and bp.enabled and bp.clinician_id is not null
       and kashcare_private.is_active_clinician(bp.tenant_id, bp.clinician_id)
  ),
  days as (
    select d::date as day
      from page,
           generate_series(greatest(p_from, kashcare_private.ist_today())::timestamp,
                           least(p_to, kashcare_private.ist_today() + page.max_days_ahead)::timestamp,
                           interval '1 day') d
  ),
  candidates as (
    select ((days.day + r.start_time) + make_interval(mins => g * (page.session_minutes + page.buffer_minutes)))
             at time zone 'Asia/Kolkata' as starts_at,
           page.session_minutes,
           array(select unnest(r.modes) intersect select unnest(page.modes) order by 1) as modes,
           page.tenant_id, page.clinician_id, page.min_notice_hours
      from page
      join kashcare.availability_rules r on r.tenant_id = page.tenant_id and r.clinician_id = page.clinician_id
      join days on extract(isodow from days.day) = r.weekday
      cross join lateral generate_series(
        0,
        floor((extract(epoch from (r.end_time - r.start_time)) / 60 - page.session_minutes)
              / (page.session_minutes + page.buffer_minutes))::integer
      ) g
  )
  select c.starts_at, c.starts_at + make_interval(mins => c.session_minutes), c.modes
    from candidates c
   where cardinality(c.modes) > 0
     and c.starts_at >= now() + make_interval(hours => c.min_notice_hours)
     and not exists (
       select 1 from kashcare.sessions s
        where s.tenant_id = c.tenant_id and s.clinician_id = c.clinician_id and s.status in ('scheduled', 'completed')
          and s.starts_at < c.starts_at + make_interval(mins => c.session_minutes) and s.ends_at > c.starts_at)
     and not exists (
       select 1 from kashcare.booking_requests b
        where b.tenant_id = c.tenant_id and b.clinician_id = c.clinician_id and b.status = 'pending'
          and b.starts_at < c.starts_at + make_interval(mins => c.session_minutes) and b.ends_at > c.starts_at)
     and not exists (
       select 1 from kashcare.time_off o
        where o.tenant_id = c.tenant_id and o.clinician_id = c.clinician_id
          and o.starts_at < c.starts_at + make_interval(mins => c.session_minutes) and o.ends_at > c.starts_at)
   order by c.starts_at
$$;

-- ---------------------------------------------------------------------------
-- Public booking API: the only thing anon can call
-- ---------------------------------------------------------------------------
create schema if not exists kashcare_booking;
revoke all on schema kashcare_booking from public;
grant usage on schema kashcare_booking to anon, authenticated, service_role;
alter default privileges in schema kashcare_booking revoke execute on functions from public;

-- Resolve a clinician's enabled booking page in a practice.
create or replace function kashcare_private.booking_page_id(p_practice text, p_clinician text)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select bp.id
    from kashcare.tenants t
    join kashcare.booking_pages bp on bp.tenant_id = t.id
   where t.slug = lower(p_practice) and bp.slug = lower(p_clinician) and bp.enabled
     and kashcare_private.is_active_clinician(t.id, bp.clinician_id)
$$;

-- Public details of a practice's booking page, or of one clinician's page
-- (p_clinician). Null when there's nothing enabled to show.
create or replace function kashcare_booking.page(p_practice text, p_clinician text default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_tenant kashcare.tenants;
  v_practice kashcare.booking_pages;
  v_clinicians jsonb;
begin
  select * into v_tenant from kashcare.tenants t where t.slug = lower(left(p_practice, 60));
  if not found then
    return null;
  end if;
  select * into v_practice from kashcare.booking_pages bp where bp.tenant_id = v_tenant.id and bp.clinician_id is null;
  if p_clinician is null and not coalesce(v_practice.enabled, false) then
    return null;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'slug', bp.slug, 'name', p.full_name, 'intro', bp.intro,
           'minutes', bp.session_minutes, 'modes', to_jsonb(bp.modes)
         ) order by p.full_name), '[]'::jsonb)
    into v_clinicians
    from kashcare.booking_pages bp
    join kashcare.profiles p on p.id = bp.clinician_id
   where bp.tenant_id = v_tenant.id and bp.clinician_id is not null and bp.enabled
     and kashcare_private.is_active_clinician(v_tenant.id, bp.clinician_id)
     and (p_clinician is null or bp.slug = lower(left(p_clinician, 60)));

  if jsonb_array_length(v_clinicians) = 0 and p_clinician is not null then
    return null;
  end if;

  return jsonb_build_object(
    'practice', jsonb_build_object(
      'slug', v_tenant.slug, 'name', v_tenant.name, 'city', v_tenant.city, 'type', v_tenant.type,
      'languages', to_jsonb(v_tenant.languages), 'intro', case when v_practice.enabled then v_practice.intro end,
      'listed', coalesce(v_practice.enabled, false)
    ),
    'clinicians', v_clinicians
  );
end
$$;

-- Free slots for a clinician over up to 14 days from p_from.
create or replace function kashcare_booking.slots(p_practice text, p_clinician text, p_from date, p_days integer default 7)
returns table (starts_at timestamptz, ends_at timestamptz, modes kashcare.session_mode[])
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_page uuid := kashcare_private.booking_page_id(left(p_practice, 60), left(p_clinician, 60));
begin
  if v_page is null then
    return;
  end if;
  return query
  select * from kashcare_private.open_slots(v_page, p_from, p_from + greatest(1, least(coalesce(p_days, 7), 14)) - 1);
end
$$;

-- Ask for a slot. Holds it until the practice confirms or declines.
-- Returns the reference the person can quote (and use to cancel).
create or replace function kashcare_booking.request(
  p_practice text,
  p_clinician text,
  p_starts_at timestamptz,
  p_mode kashcare.session_mode,
  p_name text,
  p_phone text,
  p_email text default null,
  p_for_whom text default 'self',
  p_agree boolean default false
)
returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_page kashcare.booking_pages;
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_slot record;
  v_reference text;
  v_day date := (p_starts_at at time zone 'Asia/Kolkata')::date;
begin
  if not coalesce(p_agree, false) then
    raise exception 'agreement_required' using errcode = '22023';
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 2 and 120 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;
  if v_phone !~ '^\+?[0-9]{8,15}$' then
    raise exception 'invalid_phone' using errcode = '22023';
  end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'invalid_email' using errcode = '22023';
  end if;
  if coalesce(p_for_whom, 'self') not in ('self', 'child', 'other') then
    raise exception 'invalid_request' using errcode = '22023';
  end if;

  select bp.* into v_page from kashcare.booking_pages bp
   where bp.id = kashcare_private.booking_page_id(left(p_practice, 60), left(p_clinician, 60));
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  perform kashcare_private.lock_clinician(v_page.clinician_id);

  -- Slow down floods: two open requests per phone number per practice, and
  -- at most 30 new requests per practice per hour.
  if (select count(*) from kashcare.booking_requests b
       where b.tenant_id = v_page.tenant_id and b.phone = v_phone and b.status = 'pending' and b.starts_at > now()) >= 2
     or (select count(*) from kashcare.booking_requests b
          where b.tenant_id = v_page.tenant_id and b.created_at > now() - interval '1 hour') >= 30 then
    raise exception 'too_many_requests' using errcode = '54000';
  end if;

  select * into v_slot from kashcare_private.open_slots(v_page.id, v_day, v_day) s
   where s.starts_at = p_starts_at and p_mode = any (s.modes);
  if not found then
    raise exception 'slot_unavailable' using errcode = '23P01';
  end if;

  loop
    v_reference := 'BK-' || upper(substr(translate(encode(sha256(gen_random_uuid()::text::bytea), 'base64'), '+/=01OIl', ''), 1, 6));
    exit when char_length(v_reference) = 9
          and not exists (select 1 from kashcare.booking_requests b where b.reference = v_reference);
  end loop;

  insert into kashcare.booking_requests (tenant_id, page_id, clinician_id, starts_at, ends_at, mode,
                                         name, phone, email, for_whom, reference)
  values (v_page.tenant_id, v_page.id, v_page.clinician_id, v_slot.starts_at, v_slot.ends_at, p_mode,
          btrim(p_name), v_phone, v_email, coalesce(p_for_whom, 'self'), v_reference);
  return v_reference;
end
$$;

-- The person who asked can withdraw a pending request with its reference and
-- phone number. Returns false (and reveals nothing) when they don't match.
create or replace function kashcare_booking.cancel(p_reference text, p_phone text)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
begin
  update kashcare.booking_requests b
     set status = 'cancelled', decided_at = now()
   where b.reference = upper(btrim(coalesce(p_reference, ''))) and b.phone = v_phone
     and b.status = 'pending' and b.starts_at > now();
  return found;
end
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
-- New functions start out executable by PUBLIC; take that away first.
revoke all on function
  kashcare_private.lock_clinician(uuid),
  kashcare_private.guard_session_overlap(),
  kashcare_private.guard_participants(),
  kashcare_private.guard_clinician_column(),
  kashcare_private.can_manage_calendar(uuid, uuid),
  kashcare_private.open_episode_for(uuid, uuid, uuid),
  kashcare_private.can_act_on_session(uuid, uuid, uuid),
  kashcare_private.log_time_off(),
  kashcare_private.open_slots(uuid, date, date),
  kashcare_private.booking_page_id(text, text)
from public, anon, authenticated;
grant execute on function kashcare_private.can_manage_calendar(uuid, uuid) to authenticated;

revoke all on function
  kashcare.schedule_sessions(uuid, uuid, timestamptz, integer, kashcare.session_mode, uuid[], kashcare.session_kind, text, integer, uuid, uuid),
  kashcare.reschedule_session(uuid, timestamptz, integer, text),
  kashcare.cancel_session(uuid, text, boolean),
  kashcare.record_session_outcome(uuid, kashcare.session_status),
  kashcare.list_calendar(uuid, date, date, uuid),
  kashcare.set_availability(uuid, uuid, jsonb),
  kashcare.remove_time_off(uuid),
  kashcare.confirm_booking_request(uuid, uuid),
  kashcare.decline_booking_request(uuid, text)
from public, anon;

revoke execute on all functions in schema kashcare_booking from public;
grant execute on function
  kashcare_booking.page(text, text),
  kashcare_booking.slots(text, text, date, integer),
  kashcare_booking.request(text, text, timestamptz, kashcare.session_mode, text, text, text, text, boolean),
  kashcare_booking.cancel(text, text)
to anon, authenticated, service_role;

grant execute on function
  kashcare.schedule_sessions(uuid, uuid, timestamptz, integer, kashcare.session_mode, uuid[], kashcare.session_kind, text, integer, uuid, uuid),
  kashcare.reschedule_session(uuid, timestamptz, integer, text),
  kashcare.cancel_session(uuid, text, boolean),
  kashcare.record_session_outcome(uuid, kashcare.session_status),
  kashcare.list_calendar(uuid, date, date, uuid),
  kashcare.set_availability(uuid, uuid, jsonb),
  kashcare.remove_time_off(uuid),
  kashcare.confirm_booking_request(uuid, uuid),
  kashcare.decline_booking_request(uuid, text)
to authenticated, service_role;
