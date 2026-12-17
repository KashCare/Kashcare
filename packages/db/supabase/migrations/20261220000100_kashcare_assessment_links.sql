-- Assessment library, part 2: links clients use to complete an assessment
-- themselves, and an audit entry when a clinician prints a report.
--
-- Additive and re-runnable. Adds:
--   * assessment_links: one link per request, for one scale, client and
--     episode. Only a SHA-256 hash of the link's secret is stored. A link
--     works once, expires (7 days by default, 30 at most) and can be
--     cancelled. Its rows are reached only through functions.
--   * create / list / cancel functions for clinicians assigned to the episode
--   * kashcare_links: the only functions a person without an account can
--     call (anon only; signed-in users can't). Opening a link returns the practice name and the scale's
--     instructions, items and answer labels, never the client's name.
--     Submitting records the result as the clinician who sent the link, and
--     the database scores it as it does any other result.
--   * every reason a link can't be used gives the same answer
--     (link_unavailable), so links can't be probed
--   * log_assessment_report: records an 'export' when a report is opened
--     for printing
--   * kashcare_api may switch to anon (less than authenticated) to call
--     kashcare_links for public requests

-- ---------------------------------------------------------------------------
-- The API's connection role may act as anon for public requests
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'kashcare_api') then
    grant anon to kashcare_api;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Links
-- ---------------------------------------------------------------------------
create table if not exists kashcare.assessment_links (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references kashcare.tenants (id) on delete restrict,
  client_id uuid not null,
  episode_id uuid not null,
  assessment_id uuid not null references kashcare.assessments (id) on delete restrict,
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  created_by uuid not null references kashcare.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  completed_at timestamptz,
  result_id uuid,
  revoked_at timestamptz,
  revoked_by uuid references kashcare.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, client_id, episode_id) references kashcare.episodes (tenant_id, client_id, id) on delete restrict,
  foreign key (tenant_id, result_id) references kashcare.assessment_results (tenant_id, id) on delete restrict,
  check (expires_at > created_at and expires_at <= created_at + interval '30 days'),
  check (completed_at is null or revoked_at is null),
  check ((completed_at is null) = (result_id is null)),
  check (revoked_by is null or revoked_at is not null)
);

comment on table kashcare.assessment_links is
  'Links a client uses to complete one assessment. Only a hash of the secret is stored. Reached only through functions.';

create index if not exists assessment_links_client_idx on kashcare.assessment_links (tenant_id, client_id, created_at desc);

alter table kashcare.assessment_links enable row level security;
alter table kashcare.assessment_links force row level security;
-- No grants and no policies: every read and write goes through the functions below.
revoke all on kashcare.assessment_links from public, anon, authenticated;

-- Once made, a link only moves forward: completed once, or cancelled once.
create or replace function kashcare_private.guard_assessment_link()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if (to_jsonb(new) - array['completed_at', 'result_id', 'revoked_at', 'revoked_by', 'updated_at'])
     <> (to_jsonb(old) - array['completed_at', 'result_id', 'revoked_at', 'revoked_by', 'updated_at'])
     or (old.completed_at is not null and new.completed_at is distinct from old.completed_at)
     or (old.result_id is not null and new.result_id is distinct from old.result_id)
     or (old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at) then
    raise exception 'assessment_link_immutable' using errcode = '42501';
  end if;
  return new;
end
$$;

drop trigger if exists guard_assessment_link on kashcare.assessment_links;
create trigger guard_assessment_link before update on kashcare.assessment_links
  for each row execute function kashcare_private.guard_assessment_link();

drop trigger if exists touch_updated_at on kashcare.assessment_links;
create trigger touch_updated_at before update on kashcare.assessment_links
  for each row execute function kashcare_private.touch_updated_at();

drop trigger if exists audit_row_change on kashcare.assessment_links;
create trigger audit_row_change after insert or update on kashcare.assessment_links
  for each row execute function kashcare_private.audit_row_change();

-- The hash a secret is stored under.
create or replace function kashcare_private.link_token_hash(p_token text)
returns bytea
language sql immutable set search_path = ''
as $$
  select sha256(convert_to(p_token, 'UTF8'))
$$;

-- The link behind a secret, if it can still be used; null otherwise. Locks
-- the row when p_lock is true, so a link can't be submitted twice.
create or replace function kashcare_private.usable_link(p_token text, p_lock boolean)
returns kashcare.assessment_links
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_link kashcare.assessment_links;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return null;
  end if;
  if p_lock then
    select * into v_link from kashcare.assessment_links l
    where l.token_hash = kashcare_private.link_token_hash(p_token) for update;
  else
    select * into v_link from kashcare.assessment_links l
    where l.token_hash = kashcare_private.link_token_hash(p_token);
  end if;

  if not found
     or v_link.revoked_at is not null
     or v_link.completed_at is not null
     or v_link.expires_at <= now()
     or not exists (
       select 1
       from kashcare.episodes e
       join kashcare.clients c on c.tenant_id = e.tenant_id and c.id = e.client_id
       join kashcare.assessments a on a.id = v_link.assessment_id
       where e.tenant_id = v_link.tenant_id and e.id = v_link.episode_id
         and e.deleted_at is null and e.status <> 'closed'
         and c.deleted_at is null
         and a.retired_at is null
     )
     or not kashcare_private.is_active_clinician(v_link.tenant_id, v_link.created_by) then
    return null;
  end if;
  return v_link;
end
$$;

-- ---------------------------------------------------------------------------
-- For clinicians
-- ---------------------------------------------------------------------------

-- Makes a link and returns its secret. The secret is never stored or shown again.
create or replace function kashcare.create_assessment_link(p_episode uuid, p_assessment uuid, p_valid_days integer default 7)
returns table (id uuid, token text, expires_at timestamptz)
language plpgsql volatile security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_user uuid := kashcare_private.require_user();
  v_episode kashcare.episodes;
  v_token text;
  v_id uuid;
  v_expires timestamptz;
begin
  select * into v_episode from kashcare.episodes e where e.id = p_episode and e.deleted_at is null;
  if not found
     or not kashcare_private.assigned_to_episode(v_episode.tenant_id, v_episode.id)
     or not kashcare_private.is_active_clinician(v_episode.tenant_id, v_user) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_episode.status = 'closed' then
    raise exception 'episode_closed' using errcode = '42501';
  end if;
  if p_valid_days is null or p_valid_days not between 1 and 30 then
    raise exception 'link_validity_invalid' using errcode = '22023';
  end if;
  if not exists (
    select 1 from kashcare.assessments a
    where a.id = p_assessment and a.retired_at is null
      and (a.tenant_id is null or a.tenant_id = v_episode.tenant_id)
  ) then
    raise exception 'assessment_unavailable' using errcode = '23514';
  end if;

  -- 244 random bits from two version-4 UUIDs (gen_random_uuid uses a strong source).
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_expires := now() + make_interval(days => p_valid_days);

  insert into kashcare.assessment_links (tenant_id, client_id, episode_id, assessment_id, token_hash, created_by, expires_at)
  values (v_episode.tenant_id, v_episode.client_id, v_episode.id, p_assessment, kashcare_private.link_token_hash(v_token), v_user, v_expires)
  returning assessment_links.id into v_id;

  id := v_id; token := v_token; expires_at := v_expires;
  return next;
end
$$;

-- A client's links on episodes the caller is assigned to, newest first.
-- No clinical content, so not logged as reads.
create or replace function kashcare.list_client_assessment_links(p_tenant uuid, p_client uuid)
returns table (
  id uuid,
  assessment_id uuid,
  short_name text,
  episode_id uuid,
  status text,
  created_at timestamptz,
  expires_at timestamptz,
  completed_at timestamptz,
  created_by_name text,
  result_id uuid
)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_client kashcare.clients;
begin
  perform kashcare_private.require_user();
  select * into v_client from kashcare.clients c
  where c.id = p_client and c.tenant_id = p_tenant and c.deleted_at is null;
  if not found or not kashcare_private.can_see_client(v_client.tenant_id, v_client.id, v_client.primary_clinician_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  return query
  select l.id, l.assessment_id, coalesce(a.short_name, a.name), l.episode_id,
         case
           when l.revoked_at is not null then 'cancelled'
           when l.completed_at is not null then 'completed'
           when l.expires_at <= now() then 'expired'
           else 'waiting'
         end,
         l.created_at, l.expires_at, l.completed_at, p.full_name, l.result_id
  from kashcare.assessment_links l
  join kashcare.assessments a on a.id = l.assessment_id
  left join kashcare.profiles p on p.id = l.created_by
  where l.tenant_id = v_client.tenant_id and l.client_id = v_client.id
    and kashcare_private.assigned_to_episode(l.tenant_id, l.episode_id)
  order by l.created_at desc;
end
$$;

-- Cancels a link that is still waiting.
create or replace function kashcare.revoke_assessment_link(p_link uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := kashcare_private.require_user();
  v_link kashcare.assessment_links;
begin
  select * into v_link from kashcare.assessment_links l where l.id = p_link for update;
  if not found
     or not kashcare_private.assigned_to_episode(v_link.tenant_id, v_link.episode_id)
     or not kashcare_private.is_clinician(v_link.tenant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_link.revoked_at is not null or v_link.completed_at is not null or v_link.expires_at <= now() then
    raise exception 'link_not_waiting' using errcode = '22023';
  end if;
  update kashcare.assessment_links set revoked_at = now(), revoked_by = v_user where id = v_link.id;
end
$$;

-- Records that a clinician opened a client's assessment report for printing.
create or replace function kashcare.log_assessment_report(p_tenant uuid, p_client uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_client kashcare.clients;
begin
  perform kashcare_private.require_user();
  select * into v_client from kashcare.clients c
  where c.id = p_client and c.tenant_id = p_tenant and c.deleted_at is null;
  if not found
     or not kashcare_private.can_see_client(v_client.tenant_id, v_client.id, v_client.primary_clinician_id)
     or not kashcare_private.is_clinician(v_client.tenant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform kashcare_private.log_event(v_client.tenant_id, 'export', 'clients', v_client.id, 'assessment report');
end
$$;

-- ---------------------------------------------------------------------------
-- For clients, without an account: the only functions anon can call here
-- ---------------------------------------------------------------------------
create schema if not exists kashcare_links;
revoke all on schema kashcare_links from public;
grant usage on schema kashcare_links to anon, service_role;
alter default privileges in schema kashcare_links revoke execute on functions from public;

-- What the client needs to answer: the practice name and the scale's
-- instructions, items and answer labels. No client details, no scoring.
create or replace function kashcare_links.open(p_token text)
returns table (practice_name text, short_name text, name text, stem text, items jsonb, options jsonb, expires_at timestamptz)
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_link kashcare.assessment_links := kashcare_private.usable_link(p_token, false);
begin
  if v_link.id is null then
    raise exception 'link_unavailable' using errcode = 'P0002';
  end if;
  return query
  select t.name, coalesce(a.short_name, a.name), a.name, a.scoring ->> 'stem',
         (select jsonb_agg(jsonb_build_object('id', i ->> 'id', 'text', i ->> 'text') order by n)
            from jsonb_array_elements(a.items) with ordinality as x(i, n)),
         (select jsonb_agg(jsonb_build_object('value', (o ->> 'value')::integer, 'label', o ->> 'label') order by n)
            from jsonb_array_elements(a.scoring -> 'options') with ordinality as y(o, n)),
         v_link.expires_at
  from kashcare.assessments a
  join kashcare.tenants t on t.id = v_link.tenant_id
  where a.id = v_link.assessment_id;
end
$$;

-- Records the client's answers once. The database scores them, as the
-- clinician who sent the link, and the link is used up.
create or replace function kashcare_links.submit(p_token text, p_answers jsonb)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_link kashcare.assessment_links := kashcare_private.usable_link(p_token, true);
  v_result uuid;
begin
  if v_link.id is null then
    raise exception 'link_unavailable' using errcode = 'P0002';
  end if;
  insert into kashcare.assessment_results (tenant_id, client_id, episode_id, assessment_id, answers, administered_by)
  values (v_link.tenant_id, v_link.client_id, v_link.episode_id, v_link.assessment_id, p_answers, v_link.created_by)
  returning id into v_result;
  update kashcare.assessment_links set completed_at = now(), result_id = v_result where id = v_link.id;
end
$$;

-- ---------------------------------------------------------------------------
-- Execute privileges
-- ---------------------------------------------------------------------------
revoke all on function
  kashcare_private.guard_assessment_link(),
  kashcare_private.link_token_hash(text),
  kashcare_private.usable_link(text, boolean)
from public, anon, authenticated;

revoke all on function
  kashcare.create_assessment_link(uuid, uuid, integer),
  kashcare.list_client_assessment_links(uuid, uuid),
  kashcare.revoke_assessment_link(uuid),
  kashcare.log_assessment_report(uuid, uuid)
from public, anon;

grant execute on function
  kashcare.create_assessment_link(uuid, uuid, integer),
  kashcare.list_client_assessment_links(uuid, uuid),
  kashcare.revoke_assessment_link(uuid),
  kashcare.log_assessment_report(uuid, uuid)
to authenticated, service_role;

revoke all on function kashcare_links.open(text), kashcare_links.submit(text, jsonb) from public;
-- Signed-in users can't call these: a result must be credited to the
-- clinician who sent the link, not to whoever is signed in.
revoke all on function kashcare_links.open(text), kashcare_links.submit(text, jsonb) from authenticated;
grant execute on function kashcare_links.open(text), kashcare_links.submit(text, jsonb) to anon, service_role;
