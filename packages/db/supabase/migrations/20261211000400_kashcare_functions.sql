-- KashCare Phase 1, migration 4 of 5: API functions.
--
-- Multi-step or privileged operations run as single SECURITY DEFINER functions
-- so they are atomic and write their audit events in the same transaction.
-- Each one checks permissions explicitly with the same kashcare_private
-- helpers the RLS policies use. All pin search_path = ''.
--
-- Errors deliberately do not reveal whether a record exists in another
-- practice: "not found" and "not allowed" raise the same message.

-- ---------------------------------------------------------------------------
-- Utilities
-- ---------------------------------------------------------------------------
create or replace function kashcare_private.slugify(p_text text)
returns text
language sql immutable set search_path = ''
as $$
  select coalesce(
    nullif(left(btrim(regexp_replace(lower(coalesce(p_text, '')), '[^a-z0-9]+', '-', 'g'), '-'), 40), ''),
    'practice'
  )
$$;

create or replace function kashcare_private.require_user()
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not kashcare_private.mfa_ok() then
    raise exception 'mfa_required' using errcode = '28000';
  end if;
  return auth.uid();
end
$$;

create or replace function kashcare_private.upsert_profile(p_user uuid, p_full_name text)
returns void
language sql volatile security definer set search_path = ''
as $$
  insert into kashcare.profiles (id, full_name)
  values (p_user, coalesce(left(btrim(p_full_name), 120), ''))
  on conflict (id) do update
    set full_name = case
      when coalesce(btrim(excluded.full_name), '') <> '' then excluded.full_name
      else kashcare.profiles.full_name
    end
$$;

-- ---------------------------------------------------------------------------
-- Onboarding: create a practice and make the caller its owner.
-- Solo practitioners are always clinicians; for clinics and campuses the
-- owner is also a clinician only if they see clients themselves.
-- Demo practices are never created here (seed script only).
-- ---------------------------------------------------------------------------
create or replace function kashcare.create_tenant(
  p_name text,
  p_type kashcare.tenant_type,
  p_city text default null,
  p_languages text[] default array['en'],
  p_session_minutes integer default 50,
  p_default_fee_paise integer default 0,
  p_full_name text default null,
  p_sees_clients boolean default true
)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := kashcare_private.require_user();
  v_tenant uuid;
  v_roles kashcare.member_role[] := array['owner']::kashcare.member_role[];
begin
  if (select count(*) from kashcare.tenants t where t.created_by = v_user) >= 5 then
    raise exception 'practice_limit_reached' using errcode = '54000';
  end if;

  perform set_config('kashcare.system', 'on', true);

  perform kashcare_private.upsert_profile(v_user, p_full_name);

  insert into kashcare.tenants (
    name, type, slug, city, languages, default_session_minutes, default_fee_paise,
    created_by, is_demo
  ) values (
    btrim(p_name),
    p_type,
    kashcare_private.slugify(p_name) || '-' || left(replace(gen_random_uuid()::text, '-', ''), 6),
    nullif(btrim(p_city), ''),
    coalesce(nullif(p_languages, '{}'), array['en']),
    coalesce(p_session_minutes, 50),
    coalesce(p_default_fee_paise, 0),
    v_user,
    false
  )
  returning id into v_tenant;

  if p_type = 'solo' or coalesce(p_sees_clients, true) then
    v_roles := v_roles || 'clinician'::kashcare.member_role;
  end if;

  insert into kashcare.tenant_memberships (tenant_id, user_id, roles, status)
  values (v_tenant, v_user, v_roles, 'active');

  perform set_config('kashcare.system', 'off', true);
  return v_tenant;
end
$$;

-- ---------------------------------------------------------------------------
-- Team invitations. Returns the one-time token; only its SHA-256 is stored.
-- ---------------------------------------------------------------------------
create or replace function kashcare.create_invitation(
  p_tenant uuid,
  p_email text,
  p_roles kashcare.member_role[]
)
returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := kashcare_private.require_user();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_type kashcare.tenant_type;
  v_roles kashcare.member_role[];
  v_token text;
begin
  if not kashcare_private.is_admin(p_tenant) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select array_agg(distinct r order by r) into v_roles from unnest(p_roles) as r;
  if v_roles is null then
    raise exception 'choose at least one role' using errcode = '22023';
  end if;
  if v_roles && array['client', 'guardian']::kashcare.member_role[] then
    raise exception 'role_not_available' using errcode = '22023';
  end if;
  if 'owner' = any (v_roles) and not kashcare_private.has_role(p_tenant, array['owner']::kashcare.member_role[]) then
    raise exception 'only an owner can invite another owner' using errcode = '42501';
  end if;

  select t.type into v_type from kashcare.tenants t where t.id = p_tenant;
  if 'campus_coordinator' = any (v_roles) and v_type <> 'campus' then
    raise exception 'campus_coordinator is only available to campus practices' using errcode = '22023';
  end if;

  if exists (
    select 1
    from kashcare.tenant_memberships m
    join auth.users u on u.id = m.user_id
    where m.tenant_id = p_tenant and m.status = 'active' and lower(u.email) = v_email
  ) then
    raise exception 'already_a_member' using errcode = '23505';
  end if;

  -- Only one pending invitation per email: replace any older one.
  update kashcare.invitations
     set status = 'revoked'
   where tenant_id = p_tenant and email = v_email and status = 'pending';

  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

  insert into kashcare.invitations (tenant_id, email, roles, token_hash, invited_by, expires_at)
  values (
    p_tenant, v_email, v_roles,
    encode(sha256(convert_to(v_token, 'UTF8')), 'hex'),
    v_user, now() + interval '7 days'
  );

  return v_token;
end
$$;

create or replace function kashcare.accept_invitation(p_token text, p_full_name text default null)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := kashcare_private.require_user();
  v_email text;
  v_invitation kashcare.invitations;
begin
  select lower(u.email) into v_email from auth.users u where u.id = v_user;

  select * into v_invitation
  from kashcare.invitations i
  where i.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
  for update;

  -- One message for every failure, so the token cannot be probed.
  if not found
     or v_invitation.status <> 'pending'
     or v_invitation.expires_at < now()
     or v_invitation.email <> v_email then
    raise exception 'invitation_invalid' using errcode = '22023';
  end if;

  perform set_config('kashcare.system', 'on', true);

  perform kashcare_private.upsert_profile(v_user, p_full_name);

  insert into kashcare.tenant_memberships (tenant_id, user_id, roles, status)
  values (v_invitation.tenant_id, v_user, v_invitation.roles, 'active')
  on conflict (tenant_id, user_id) do update
    set roles = excluded.roles, status = 'active';

  update kashcare.invitations
     set status = 'accepted', accepted_by = v_user, accepted_at = now()
   where id = v_invitation.id;

  perform set_config('kashcare.system', 'off', true);
  return v_invitation.tenant_id;
end
$$;

-- ---------------------------------------------------------------------------
-- Login event: one row per practice the user is an active member of.
-- Called by the server right after a successful sign-in.
-- ---------------------------------------------------------------------------
create or replace function kashcare.log_login(p_ip text default null, p_user_agent text default null)
returns integer
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := kashcare_private.require_user();
  v_tenant uuid;
  v_count integer := 0;
begin
  for v_tenant in
    select m.tenant_id from kashcare.tenant_memberships m
    where m.user_id = v_user and m.status = 'active'
  loop
    perform kashcare_private.log_event(
      v_tenant, 'login', 'auth_session', null, null, null,
      kashcare_private.safe_inet(p_ip), left(p_user_agent, 300)
    );
    v_count := v_count + 1;
  end loop;
  return v_count;
end
$$;

-- ---------------------------------------------------------------------------
-- Soft delete with a reason. There is no hard delete anywhere.
-- Signed notes, consents, sessions, episodes and billing records are not
-- deletable here (they are amended, revoked, cancelled, closed or voided).
-- ---------------------------------------------------------------------------
create or replace function kashcare.soft_delete(p_entity text, p_id uuid, p_reason text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := kashcare_private.require_user();
  v_tenant uuid;
  v_allowed boolean := false;
  r record;
begin
  if p_reason is null or char_length(btrim(p_reason)) < 3 then
    raise exception 'reason_required' using errcode = '22023';
  end if;

  if p_entity = 'clients' then
    select c.tenant_id into v_tenant from kashcare.clients c where c.id = p_id and c.deleted_at is null;
    v_allowed := kashcare_private.is_admin(v_tenant);
  elsif p_entity = 'guardians' then
    select g.tenant_id into v_tenant from kashcare.guardians g where g.id = p_id and g.deleted_at is null;
    v_allowed := kashcare_private.is_admin(v_tenant);
  elsif p_entity = 'notes' then
    select n.tenant_id, n.author_id, n.status into r from kashcare.notes n where n.id = p_id and n.deleted_at is null;
    v_tenant := r.tenant_id;
    v_allowed := r.status = 'draft' and r.author_id = v_user and kashcare_private.is_clinician(v_tenant);
  elsif p_entity = 'assessment_results' then
    select a.tenant_id, a.administered_by into r from kashcare.assessment_results a where a.id = p_id and a.deleted_at is null;
    v_tenant := r.tenant_id;
    v_allowed := r.administered_by = v_user and kashcare_private.is_clinician(v_tenant);
  elsif p_entity = 'treatment_plans' then
    select p.tenant_id, p.episode_id into r from kashcare.treatment_plans p where p.id = p_id and p.deleted_at is null;
    v_tenant := r.tenant_id;
    v_allowed := kashcare_private.assigned_to_episode(v_tenant, r.episode_id);
  elsif p_entity = 'treatment_goals' then
    select g.tenant_id, g.plan_id into r from kashcare.treatment_goals g where g.id = p_id and g.deleted_at is null;
    v_tenant := r.tenant_id;
    v_allowed := kashcare_private.plan_assigned(v_tenant, r.plan_id);
  elsif p_entity = 'documents' then
    select d.tenant_id, d.client_id into r from kashcare.documents d where d.id = p_id and d.deleted_at is null;
    v_tenant := r.tenant_id;
    v_allowed := kashcare_private.on_care_team(v_tenant, r.client_id);
  else
    raise exception 'entity_not_deletable' using errcode = '22023';
  end if;

  if v_tenant is null or not coalesce(v_allowed, false) then
    raise exception 'not_found_or_forbidden' using errcode = '42501';
  end if;

  execute format(
    'update kashcare.%I set deleted_at = now(), deleted_by = $1, delete_reason = $2 where id = $3',
    p_entity
  ) using v_user, left(btrim(p_reason), 500), p_id;
end
$$;

-- ---------------------------------------------------------------------------
-- Sign and lock a note. Only its author can sign; signed notes are immutable
-- (enforced by kashcare_private.guard_notes).
-- ---------------------------------------------------------------------------
create or replace function kashcare.sign_note(p_note uuid)
returns timestamptz
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := kashcare_private.require_user();
  v_note kashcare.notes;
  v_signed_at timestamptz := now();
begin
  select * into v_note from kashcare.notes n where n.id = p_note and n.deleted_at is null for update;

  if not found or v_note.author_id <> v_user or not kashcare_private.is_clinician(v_note.tenant_id) then
    raise exception 'not_found_or_forbidden' using errcode = '42501';
  end if;
  if v_note.status = 'signed' then
    raise exception 'note_already_signed' using errcode = '22023';
  end if;
  if v_note.content = '{}'::jsonb then
    raise exception 'note_empty' using errcode = '22023';
  end if;

  update kashcare.notes
     set status = 'signed', signed_at = v_signed_at, signed_by = v_user
   where id = p_note;

  return v_signed_at;
end
$$;

-- ---------------------------------------------------------------------------
-- Audited reads. Every call writes one `read` event per record returned.
-- ---------------------------------------------------------------------------
create or replace function kashcare.read_client_profile(p_client uuid)
returns kashcare.clients
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_client kashcare.clients;
begin
  perform kashcare_private.require_user();
  select * into v_client from kashcare.clients c where c.id = p_client and c.deleted_at is null;
  if not found or not kashcare_private.can_see_client(v_client.tenant_id, v_client.id, v_client.primary_clinician_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform kashcare_private.log_event(v_client.tenant_id, 'read', 'clients', v_client.id);
  return v_client;
end
$$;

create or replace function kashcare.read_episode(p_episode uuid)
returns kashcare.episodes
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_episode kashcare.episodes;
begin
  perform kashcare_private.require_user();
  select * into v_episode from kashcare.episodes e where e.id = p_episode and e.deleted_at is null;
  if not found or not kashcare_private.can_see_episode(v_episode.tenant_id, v_episode.id, v_episode.primary_clinician_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform kashcare_private.log_event(v_episode.tenant_id, 'read', 'episodes', v_episode.id);
  return v_episode;
end
$$;

create or replace function kashcare.read_note(p_note uuid)
returns kashcare.notes
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_note kashcare.notes;
begin
  perform kashcare_private.require_user();
  select * into v_note from kashcare.notes n where n.id = p_note and n.deleted_at is null;
  if not found or not kashcare_private.can_read_note(v_note.tenant_id, v_note.episode_id, v_note.author_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform kashcare_private.log_event(v_note.tenant_id, 'read', 'notes', v_note.id);
  return v_note;
end
$$;

create or replace function kashcare.list_episode_notes(p_episode uuid)
returns setof kashcare.notes
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_episode kashcare.episodes;
  v_note kashcare.notes;
begin
  perform kashcare_private.require_user();
  select * into v_episode from kashcare.episodes e where e.id = p_episode and e.deleted_at is null;
  if not found or not kashcare_private.can_see_episode(v_episode.tenant_id, v_episode.id, v_episode.primary_clinician_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  for v_note in
    select * from kashcare.notes n
    where n.tenant_id = v_episode.tenant_id and n.episode_id = v_episode.id and n.deleted_at is null
      and kashcare_private.can_read_note(n.tenant_id, n.episode_id, n.author_id)
    order by n.created_at desc
  loop
    perform kashcare_private.log_event(v_note.tenant_id, 'read', 'notes', v_note.id);
    return next v_note;
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- Execute privileges: functions are callable by signed-in users only.
-- ---------------------------------------------------------------------------
revoke all on all functions in schema kashcare from public, anon, authenticated;
revoke execute on function
  kashcare_private.slugify(text),
  kashcare_private.require_user(),
  kashcare_private.upsert_profile(uuid, text)
from public, anon, authenticated;

grant execute on function
  kashcare.create_tenant(text, kashcare.tenant_type, text, text[], integer, integer, text, boolean),
  kashcare.create_invitation(uuid, text, kashcare.member_role[]),
  kashcare.accept_invitation(text, text),
  kashcare.log_login(text, text),
  kashcare.soft_delete(text, uuid, text),
  kashcare.sign_note(uuid),
  kashcare.read_client_profile(uuid),
  kashcare.read_episode(uuid),
  kashcare.read_note(uuid),
  kashcare.list_episode_notes(uuid)
to authenticated;

grant execute on all functions in schema kashcare to service_role;
