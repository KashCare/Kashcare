-- Resource library: worksheets, handouts and links a practice keeps, and
-- links a clinician shares so a client can open one without an account.
--
-- Additive and re-runnable. Adds:
--   * resources: a file (PDF, PNG or JPEG, at most 10 MB) or an https link.
--     Every resource says what rights the practice holds over it; one marked
--     practitioner_only can't be shared with clients. Staff of the practice
--     can read the library; owners, clinic admins and clinicians add to it;
--     a clinician edits or archives only what they added.
--   * resource_files: the file's bytes, kept apart so lists never load them.
--     Reached only through functions. A practice holds at most 100 MB of
--     files. The database checks each file's first bytes match its type.
--     Owners and clinic admins can remove a file for good (for example one
--     uploaded by mistake), with a reason that goes to the audit log.
--   * resource_shares: one link per share, for one resource and one client.
--     Only a SHA-256 hash of the link's secret is stored. A link can be opened
--     many times until it expires (30 days by default, 90 at most) or is
--     cancelled. It also stops working if the resource is archived, its file
--     removed, its rights changed to practitioner_only, the client deleted,
--     or the clinician who shared it leaves the practice. Shares are listed
--     only to the client's clinicians.
--   * kashcare_resources: the only functions a person without an account can
--     call here (anon only). Opening a link returns the practice name and the
--     resource, never the client's name. Every reason a link can't be used
--     gives the same answer (link_unavailable).
--
-- Rights are a text check, not an enum, so the list can change without an
-- irreversible type change.

-- ---------------------------------------------------------------------------
-- Resources
-- ---------------------------------------------------------------------------
create table if not exists kashcare.resources (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references kashcare.tenants (id) on delete restrict,
  kind text not null check (kind in ('file', 'link')),
  title text not null check (char_length(title) between 2 and 200),
  description text check (char_length(description) <= 2000),
  url text check (url ~ '^https://[^[:space:]]{4,}$' and char_length(url) <= 2000),
  file_name text check (char_length(file_name) between 1 and 255),
  mime_type text check (mime_type in ('application/pdf', 'image/png', 'image/jpeg')),
  size_bytes integer check (size_bytes between 1 and 10485760),
  rights text not null check (rights in ('own_work', 'licensed', 'open_licence', 'practitioner_only')),
  source text check (char_length(source) <= 300),
  created_by uuid not null references kashcare.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  archived_by uuid references kashcare.profiles (id) on delete set null,
  file_removed_at timestamptz,
  unique (tenant_id, id),
  check (
    (kind = 'link' and url is not null and file_name is null and mime_type is null and size_bytes is null)
    or (kind = 'file' and url is null and file_name is not null and mime_type is not null and size_bytes is not null)
  ),
  check (archived_by is null or archived_at is not null),
  check (file_removed_at is null or (kind = 'file' and archived_at is not null))
);

comment on table kashcare.resources is
  'A practice''s worksheets, handouts and links. Written only through functions.';

create index if not exists resources_tenant_idx on kashcare.resources (tenant_id, created_at desc);

alter table kashcare.resources enable row level security;
alter table kashcare.resources force row level security;
revoke all on kashcare.resources from public, anon, authenticated;
grant select on kashcare.resources to authenticated;

drop policy if exists resources_select on kashcare.resources;
create policy resources_select on kashcare.resources
  for select to authenticated
  using (kashcare_private.is_staff(tenant_id));

-- Kind, file and author never change; a removed file stays removed.
create or replace function kashcare_private.guard_resource()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.id <> old.id or new.tenant_id <> old.tenant_id or new.kind <> old.kind
     or new.created_by <> old.created_by or new.created_at <> old.created_at
     or new.file_name is distinct from old.file_name
     or new.mime_type is distinct from old.mime_type
     or new.size_bytes is distinct from old.size_bytes
     or (old.file_removed_at is not null and new.file_removed_at is distinct from old.file_removed_at) then
    raise exception 'resource_immutable' using errcode = '42501';
  end if;
  return new;
end
$$;

drop trigger if exists guard_resource on kashcare.resources;
create trigger guard_resource before update on kashcare.resources
  for each row execute function kashcare_private.guard_resource();

drop trigger if exists touch_updated_at on kashcare.resources;
create trigger touch_updated_at before update on kashcare.resources
  for each row execute function kashcare_private.touch_updated_at();

drop trigger if exists audit_row_change on kashcare.resources;
create trigger audit_row_change after insert or update on kashcare.resources
  for each row execute function kashcare_private.audit_row_change();

-- ---------------------------------------------------------------------------
-- File contents
-- ---------------------------------------------------------------------------
create table if not exists kashcare.resource_files (
  resource_id uuid primary key,
  tenant_id uuid not null,
  content bytea not null check (octet_length(content) between 1 and 10485760),
  sha256 bytea not null check (octet_length(sha256) = 32),
  foreign key (tenant_id, resource_id) references kashcare.resources (tenant_id, id) on delete restrict
);

comment on table kashcare.resource_files is
  'The bytes of a file resource. Reached only through functions. Not audited row by row: the resource row is.';

alter table kashcare.resource_files enable row level security;
alter table kashcare.resource_files force row level security;
-- No grants and no policies: every read and write goes through the functions below.
revoke all on kashcare.resource_files from public, anon, authenticated;

-- A file's bytes never change. Deleting is allowed only through remove_resource_file.
create or replace function kashcare_private.guard_resource_file()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'resource_immutable' using errcode = '42501';
end
$$;

drop trigger if exists guard_resource_file on kashcare.resource_files;
create trigger guard_resource_file before update on kashcare.resource_files
  for each row execute function kashcare_private.guard_resource_file();

-- ---------------------------------------------------------------------------
-- Shares
-- ---------------------------------------------------------------------------
create table if not exists kashcare.resource_shares (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references kashcare.tenants (id) on delete restrict,
  resource_id uuid not null,
  client_id uuid not null,
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  created_by uuid not null references kashcare.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_by uuid references kashcare.profiles (id) on delete set null,
  first_opened_at timestamptz,
  last_opened_at timestamptz,
  open_count integer not null default 0 check (open_count >= 0),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, resource_id) references kashcare.resources (tenant_id, id) on delete restrict,
  foreign key (tenant_id, client_id) references kashcare.clients (tenant_id, id) on delete restrict,
  check (expires_at > created_at and expires_at <= created_at + interval '90 days'),
  check (revoked_by is null or revoked_at is not null),
  check ((first_opened_at is null) = (open_count = 0))
);

comment on table kashcare.resource_shares is
  'Links a client uses to open one resource. Only a hash of the secret is stored. Reached only through functions.';

create index if not exists resource_shares_client_idx on kashcare.resource_shares (tenant_id, client_id, created_at desc);
create index if not exists resource_shares_resource_idx on kashcare.resource_shares (tenant_id, resource_id);

alter table kashcare.resource_shares enable row level security;
alter table kashcare.resource_shares force row level security;
revoke all on kashcare.resource_shares from public, anon, authenticated;

-- Once made, a share only records opens and, once, a cancellation.
create or replace function kashcare_private.guard_resource_share()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_moving text[] := array['revoked_at', 'revoked_by', 'first_opened_at', 'last_opened_at', 'open_count', 'updated_at'];
begin
  if (to_jsonb(new) - v_moving) <> (to_jsonb(old) - v_moving)
     or (old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at)
     or (old.first_opened_at is not null and new.first_opened_at is distinct from old.first_opened_at)
     or new.open_count < old.open_count then
    raise exception 'resource_share_immutable' using errcode = '42501';
  end if;
  return new;
end
$$;

drop trigger if exists guard_resource_share on kashcare.resource_shares;
create trigger guard_resource_share before update on kashcare.resource_shares
  for each row execute function kashcare_private.guard_resource_share();

drop trigger if exists touch_updated_at on kashcare.resource_shares;
create trigger touch_updated_at before update on kashcare.resource_shares
  for each row execute function kashcare_private.touch_updated_at();

drop trigger if exists audit_row_change on kashcare.resource_shares;
create trigger audit_row_change after insert or update on kashcare.resource_shares
  for each row execute function kashcare_private.audit_row_change();

-- ---------------------------------------------------------------------------
-- Private helpers
-- ---------------------------------------------------------------------------

-- Who may add to the library.
create or replace function kashcare_private.can_add_resources(p_tenant uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select kashcare_private.has_role(p_tenant, array['owner', 'clinic_admin', 'clinician']::kashcare.member_role[])
$$;

-- Who may edit or archive this resource: its author, or an owner or clinic admin.
create or replace function kashcare_private.can_edit_resource(p_tenant uuid, p_created_by uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select kashcare_private.is_admin(p_tenant)
      or (p_created_by = auth.uid() and kashcare_private.can_add_resources(p_tenant))
$$;

-- The type a file's first bytes show, or null when it isn't one we accept.
create or replace function kashcare_private.sniff_resource_type(p_content bytea)
returns text
language sql immutable set search_path = ''
as $$
  select case
    when substring(p_content from 1 for 5) = '\x255044462d'::bytea then 'application/pdf'
    when substring(p_content from 1 for 8) = '\x89504e470d0a1a0a'::bytea then 'image/png'
    when substring(p_content from 1 for 3) = '\xffd8ff'::bytea then 'image/jpeg'
  end
$$;

-- A file name safe to show and to offer as a download name: no folders, no
-- control characters, no quotes.
create or replace function kashcare_private.clean_file_name(p_name text)
returns text
language sql immutable set search_path = ''
as $$
  select nullif(left(btrim(regexp_replace(regexp_replace(coalesce(p_name, ''), '^.*[/\\]', ''), '[[:cntrl:]"<>|*?:]', '', 'g')), 255), '')
$$;

-- An optional text field: trimmed, and null when empty.
create or replace function kashcare_private.optional_text(p_value text)
returns text
language sql immutable set search_path = ''
as $$
  select nullif(btrim(p_value), '')
$$;

-- Is this not an acceptable link? Only https, no spaces, at most 2,000 characters.
create or replace function kashcare_private.bad_url(p_url text)
returns boolean
language sql immutable set search_path = ''
as $$
  select p_url is null or btrim(p_url) !~ '^https://[^[:space:]]{4,}$' or char_length(btrim(p_url)) > 2000
$$;

-- Checks the fields both create and update share.
create or replace function kashcare_private.check_resource_fields(
  p_title text, p_description text, p_rights text, p_source text
)
returns void
language plpgsql immutable set search_path = ''
as $$
begin
  if p_title is null or char_length(btrim(p_title)) not between 2 and 200 then
    raise exception 'resource_title_invalid' using errcode = '22023';
  end if;
  if char_length(btrim(p_description)) > 2000 then
    raise exception 'resource_description_invalid' using errcode = '22023';
  end if;
  if p_rights is null or p_rights not in ('own_work', 'licensed', 'open_licence', 'practitioner_only') then
    raise exception 'resource_rights_invalid' using errcode = '22023';
  end if;
  if char_length(btrim(p_source)) > 300 then
    raise exception 'resource_source_invalid' using errcode = '22023';
  end if;
end
$$;

-- The share behind a secret, if it can still be used; null otherwise.
create or replace function kashcare_private.usable_resource_share(p_token text, p_lock boolean)
returns kashcare.resource_shares
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_share kashcare.resource_shares;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return null;
  end if;
  if p_lock then
    select * into v_share from kashcare.resource_shares s
    where s.token_hash = kashcare_private.link_token_hash(p_token) for update;
  else
    select * into v_share from kashcare.resource_shares s
    where s.token_hash = kashcare_private.link_token_hash(p_token);
  end if;

  if not found
     or v_share.revoked_at is not null
     or v_share.expires_at <= now()
     or not exists (
       select 1
       from kashcare.resources r
       join kashcare.clients c on c.tenant_id = r.tenant_id and c.id = v_share.client_id
       where r.tenant_id = v_share.tenant_id and r.id = v_share.resource_id
         and r.archived_at is null
         and r.file_removed_at is null
         and r.rights <> 'practitioner_only'
         and (r.kind = 'link' or exists (select 1 from kashcare.resource_files f where f.resource_id = r.id))
         and c.deleted_at is null
     )
     or not kashcare_private.is_active_clinician(v_share.tenant_id, v_share.created_by) then
    return null;
  end if;
  return v_share;
end
$$;

-- ---------------------------------------------------------------------------
-- The library, for staff
-- ---------------------------------------------------------------------------

-- Adds a file (p_content, p_file_name; the type is read from the bytes) or a
-- link (p_url). Returns the new resource's id.
create or replace function kashcare.create_resource(
  p_tenant uuid,
  p_kind text,
  p_title text,
  p_description text,
  p_rights text,
  p_source text,
  p_url text default null,
  p_file_name text default null,
  p_content bytea default null
)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := kashcare_private.require_user();
  v_id uuid;
  v_type text;
  v_name text;
  v_used bigint;
begin
  if not kashcare_private.is_staff(p_tenant) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not kashcare_private.can_add_resources(p_tenant) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform kashcare_private.check_resource_fields(p_title, p_description, p_rights, p_source);

  if p_kind = 'link' then
    if p_content is not null or p_file_name is not null then
      raise exception 'resource_kind_invalid' using errcode = '22023';
    end if;
    if p_url is null or kashcare_private.bad_url(p_url) then
      raise exception 'resource_url_invalid' using errcode = '22023';
    end if;
    insert into kashcare.resources (tenant_id, kind, title, description, url, rights, source, created_by)
    values (p_tenant, 'link', btrim(p_title), kashcare_private.optional_text(p_description), btrim(p_url), p_rights,
            kashcare_private.optional_text(p_source), v_user)
    returning id into v_id;
    return v_id;
  end if;

  if p_kind is distinct from 'file' or p_url is not null then
    raise exception 'resource_kind_invalid' using errcode = '22023';
  end if;
  if p_content is null or octet_length(p_content) = 0 then
    raise exception 'resource_file_missing' using errcode = '22023';
  end if;
  if octet_length(p_content) > 10485760 then
    raise exception 'resource_file_too_large' using errcode = '22023';
  end if;
  v_type := kashcare_private.sniff_resource_type(p_content);
  if v_type is null then
    raise exception 'resource_file_type' using errcode = '22023';
  end if;
  v_name := kashcare_private.clean_file_name(p_file_name);
  if v_name is null then
    raise exception 'resource_file_name_invalid' using errcode = '22023';
  end if;

  -- One upload at a time per practice, so two can't both slip under the quota.
  perform pg_advisory_xact_lock(hashtextextended('kashcare.resource_quota:' || p_tenant::text, 0));
  select coalesce(sum(r.size_bytes), 0) into v_used
  from kashcare.resources r
  where r.tenant_id = p_tenant and r.kind = 'file' and r.file_removed_at is null;
  if v_used + octet_length(p_content) > 104857600 then
    raise exception 'resource_quota_exceeded' using errcode = '23514';
  end if;

  insert into kashcare.resources (tenant_id, kind, title, description, file_name, mime_type, size_bytes, rights, source, created_by)
  values (p_tenant, 'file', btrim(p_title), kashcare_private.optional_text(p_description), v_name, v_type, octet_length(p_content),
          p_rights, kashcare_private.optional_text(p_source), v_user)
  returning id into v_id;
  insert into kashcare.resource_files (resource_id, tenant_id, content, sha256)
  values (v_id, p_tenant, p_content, sha256(p_content));
  return v_id;
end
$$;

-- Changes a resource's details. A file can't be replaced: add a new resource.
create or replace function kashcare.update_resource(
  p_resource uuid,
  p_title text,
  p_description text,
  p_rights text,
  p_source text,
  p_url text default null
)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_resource kashcare.resources;
begin
  perform kashcare_private.require_user();
  select * into v_resource from kashcare.resources r where r.id = p_resource for update;
  if not found or not kashcare_private.is_staff(v_resource.tenant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not kashcare_private.can_edit_resource(v_resource.tenant_id, v_resource.created_by) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_resource.archived_at is not null then
    raise exception 'resource_archived' using errcode = '22023';
  end if;
  perform kashcare_private.check_resource_fields(p_title, p_description, p_rights, p_source);
  if v_resource.kind = 'link' and (p_url is null or kashcare_private.bad_url(p_url)) then
    raise exception 'resource_url_invalid' using errcode = '22023';
  end if;
  if v_resource.kind = 'file' and p_url is not null then
    raise exception 'resource_kind_invalid' using errcode = '22023';
  end if;

  update kashcare.resources set
    title = btrim(p_title),
    description = kashcare_private.optional_text(p_description),
    rights = p_rights,
    source = kashcare_private.optional_text(p_source),
    url = case when kind = 'link' then btrim(p_url) end
  where id = v_resource.id;
end
$$;

-- Takes a resource out of the library and cancels its open shares.
create or replace function kashcare.archive_resource(p_resource uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := kashcare_private.require_user();
  v_resource kashcare.resources;
begin
  select * into v_resource from kashcare.resources r where r.id = p_resource for update;
  if not found or not kashcare_private.is_staff(v_resource.tenant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not kashcare_private.can_edit_resource(v_resource.tenant_id, v_resource.created_by) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_resource.archived_at is not null then
    raise exception 'resource_archived' using errcode = '22023';
  end if;
  update kashcare.resources set archived_at = now(), archived_by = v_user where id = v_resource.id;
  update kashcare.resource_shares set revoked_at = now(), revoked_by = v_user
  where tenant_id = v_resource.tenant_id and resource_id = v_resource.id and revoked_at is null and expires_at > now();
end
$$;

-- Puts an archived resource back. Cancelled shares stay cancelled.
create or replace function kashcare.restore_resource(p_resource uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_resource kashcare.resources;
begin
  perform kashcare_private.require_user();
  select * into v_resource from kashcare.resources r where r.id = p_resource for update;
  if not found or not kashcare_private.is_staff(v_resource.tenant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not kashcare_private.can_edit_resource(v_resource.tenant_id, v_resource.created_by) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_resource.archived_at is null then
    raise exception 'resource_not_archived' using errcode = '22023';
  end if;
  if v_resource.file_removed_at is not null then
    raise exception 'resource_file_removed' using errcode = '22023';
  end if;
  update kashcare.resources set archived_at = null, archived_by = null where id = v_resource.id;
end
$$;

-- Deletes a file's bytes for good (for example, one uploaded by mistake).
-- Owners and clinic admins only, with a reason. The resource stays, archived,
-- so its shares and the audit trail still make sense.
create or replace function kashcare.remove_resource_file(p_resource uuid, p_reason text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := kashcare_private.require_user();
  v_resource kashcare.resources;
begin
  select * into v_resource from kashcare.resources r where r.id = p_resource for update;
  if not found or not kashcare_private.is_staff(v_resource.tenant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not kashcare_private.is_admin(v_resource.tenant_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_resource.kind <> 'file' or v_resource.file_removed_at is not null then
    raise exception 'resource_file_removed' using errcode = '22023';
  end if;
  perform kashcare_private.require_reason(p_reason);

  delete from kashcare.resource_files where resource_id = v_resource.id;
  update kashcare.resources set
    archived_at = coalesce(archived_at, now()),
    archived_by = coalesce(archived_by, v_user),
    file_removed_at = now()
  where id = v_resource.id;
  update kashcare.resource_shares set revoked_at = now(), revoked_by = v_user
  where tenant_id = v_resource.tenant_id and resource_id = v_resource.id and revoked_at is null and expires_at > now();
  perform kashcare_private.log_event(v_resource.tenant_id, 'delete', 'resource_files', v_resource.id, btrim(p_reason));
end
$$;

-- The library, newest first, with who added each resource and whether the
-- caller may change it.
create or replace function kashcare.list_resources(p_tenant uuid)
returns table (
  id uuid,
  kind text,
  title text,
  description text,
  url text,
  file_name text,
  mime_type text,
  size_bytes integer,
  rights text,
  source text,
  created_at timestamptz,
  updated_at timestamptz,
  created_by_name text,
  archived_at timestamptz,
  file_removed_at timestamptz,
  can_edit boolean,
  active_shares integer
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform kashcare_private.require_user();
  if not kashcare_private.is_staff(p_tenant) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return query
  select r.id, r.kind, r.title, r.description, r.url, r.file_name, r.mime_type, r.size_bytes, r.rights, r.source,
         r.created_at, r.updated_at, p.full_name, r.archived_at, r.file_removed_at,
         kashcare_private.can_edit_resource(r.tenant_id, r.created_by),
         (select count(*)::integer from kashcare.resource_shares s
           where s.tenant_id = r.tenant_id and s.resource_id = r.id and s.revoked_at is null and s.expires_at > now())
  from kashcare.resources r
  left join kashcare.profiles p on p.id = r.created_by
  where r.tenant_id = p_tenant
  order by r.archived_at is not null, r.created_at desc;
end
$$;

-- How much of the practice's file allowance is used.
create or replace function kashcare.resource_storage(p_tenant uuid)
returns table (used_bytes bigint, limit_bytes bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform kashcare_private.require_user();
  if not kashcare_private.is_staff(p_tenant) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return query
  select coalesce(sum(r.size_bytes), 0)::bigint, 104857600::bigint
  from kashcare.resources r
  where r.tenant_id = p_tenant and r.kind = 'file' and r.file_removed_at is null;
end
$$;

-- A file's bytes, for staff of its practice.
create or replace function kashcare.resource_file(p_resource uuid)
returns table (file_name text, mime_type text, content bytea)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_resource kashcare.resources;
begin
  perform kashcare_private.require_user();
  select * into v_resource from kashcare.resources r where r.id = p_resource;
  if not found or not kashcare_private.is_staff(v_resource.tenant_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_resource.kind <> 'file' or v_resource.file_removed_at is not null then
    raise exception 'resource_file_removed' using errcode = 'P0002';
  end if;
  return query
  select v_resource.file_name, v_resource.mime_type, f.content
  from kashcare.resource_files f where f.resource_id = v_resource.id;
end
$$;

-- ---------------------------------------------------------------------------
-- Sharing with a client, for the client's clinicians
-- ---------------------------------------------------------------------------

-- Is the caller one of this client's clinicians (primary, or on an episode)?
create or replace function kashcare_private.shares_for_client(p_tenant uuid, p_client uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select kashcare_private.is_clinician(p_tenant) and kashcare_private.on_care_team(p_tenant, p_client)
$$;

-- Makes a link for the client to open one resource. Returns its secret once.
create or replace function kashcare.share_resource(p_resource uuid, p_client uuid, p_valid_days integer default 30)
returns table (id uuid, token text, expires_at timestamptz)
language plpgsql volatile security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_user uuid := kashcare_private.require_user();
  v_resource kashcare.resources;
  v_token text;
  v_id uuid;
  v_expires timestamptz;
begin
  select * into v_resource from kashcare.resources r where r.id = p_resource;
  if not found or not kashcare_private.is_staff(v_resource.tenant_id) then
    raise exception 'resource_not_found' using errcode = 'P0002';
  end if;
  if not exists (
    select 1 from kashcare.clients c
    where c.id = p_client and c.tenant_id = v_resource.tenant_id and c.deleted_at is null
  ) or not kashcare_private.shares_for_client(v_resource.tenant_id, p_client) then
    raise exception 'client_not_found' using errcode = 'P0002';
  end if;
  if v_resource.archived_at is not null then
    raise exception 'resource_archived' using errcode = '22023';
  end if;
  if v_resource.rights = 'practitioner_only' then
    raise exception 'resource_not_shareable' using errcode = '23514';
  end if;
  if p_valid_days is null or p_valid_days not between 1 and 90 then
    raise exception 'link_validity_invalid' using errcode = '22023';
  end if;

  -- 244 random bits from two version-4 UUIDs (gen_random_uuid uses a strong source).
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_expires := now() + make_interval(days => p_valid_days);

  insert into kashcare.resource_shares (tenant_id, resource_id, client_id, token_hash, created_by, expires_at)
  values (v_resource.tenant_id, v_resource.id, p_client, kashcare_private.link_token_hash(v_token), v_user, v_expires)
  returning resource_shares.id into v_id;

  id := v_id; token := v_token; expires_at := v_expires;
  return next;
end
$$;

-- Resources shared with a client, newest first. For the client's clinicians.
create or replace function kashcare.list_client_resource_shares(p_tenant uuid, p_client uuid)
returns table (
  id uuid,
  resource_id uuid,
  title text,
  kind text,
  status text,
  created_at timestamptz,
  expires_at timestamptz,
  created_by_name text,
  open_count integer,
  last_opened_at timestamptz
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform kashcare_private.require_user();
  if not exists (
    select 1 from kashcare.clients c where c.id = p_client and c.tenant_id = p_tenant and c.deleted_at is null
  ) or not kashcare_private.shares_for_client(p_tenant, p_client) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  return query
  select s.id, s.resource_id, r.title, r.kind,
         case
           when s.revoked_at is not null then 'cancelled'
           when s.expires_at <= now() then 'expired'
           when r.archived_at is not null or r.rights = 'practitioner_only' then 'unavailable'
           when not kashcare_private.is_active_clinician(s.tenant_id, s.created_by) then 'unavailable'
           else 'active'
         end,
         s.created_at, s.expires_at, p.full_name, s.open_count, s.last_opened_at
  from kashcare.resource_shares s
  join kashcare.resources r on r.tenant_id = s.tenant_id and r.id = s.resource_id
  left join kashcare.profiles p on p.id = s.created_by
  where s.tenant_id = p_tenant and s.client_id = p_client
  order by s.created_at desc;
end
$$;

-- Cancels a share that is still active.
create or replace function kashcare.revoke_resource_share(p_share uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := kashcare_private.require_user();
  v_share kashcare.resource_shares;
begin
  select * into v_share from kashcare.resource_shares s where s.id = p_share for update;
  if not found or not kashcare_private.shares_for_client(v_share.tenant_id, v_share.client_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_share.revoked_at is not null or v_share.expires_at <= now() then
    raise exception 'link_not_active' using errcode = '22023';
  end if;
  update kashcare.resource_shares set revoked_at = now(), revoked_by = v_user where id = v_share.id;
end
$$;

-- ---------------------------------------------------------------------------
-- For clients, without an account: the only functions anon can call here
-- ---------------------------------------------------------------------------
create schema if not exists kashcare_resources;
revoke all on schema kashcare_resources from public;
grant usage on schema kashcare_resources to anon, service_role;
alter default privileges in schema kashcare_resources revoke execute on functions from public;

-- What the client sees: the practice name and the resource. Never the
-- client's details. Counts the open.
create or replace function kashcare_resources.open(p_token text)
returns table (
  practice_name text,
  title text,
  description text,
  kind text,
  url text,
  file_name text,
  mime_type text,
  size_bytes integer,
  source text,
  expires_at timestamptz
)
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_share kashcare.resource_shares := kashcare_private.usable_resource_share(p_token, true);
begin
  if v_share.id is null then
    raise exception 'link_unavailable' using errcode = 'P0002';
  end if;
  update kashcare.resource_shares set
    open_count = open_count + 1,
    first_opened_at = coalesce(first_opened_at, now()),
    last_opened_at = now()
  where id = v_share.id;
  return query
  select t.name, r.title, r.description, r.kind, r.url, r.file_name, r.mime_type, r.size_bytes, r.source, v_share.expires_at
  from kashcare.resources r
  join kashcare.tenants t on t.id = r.tenant_id
  where r.tenant_id = v_share.tenant_id and r.id = v_share.resource_id;
end
$$;

-- The file behind a share.
create or replace function kashcare_resources.file(p_token text)
returns table (file_name text, mime_type text, content bytea)
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_share kashcare.resource_shares := kashcare_private.usable_resource_share(p_token, false);
begin
  if v_share.id is null or not exists (
    select 1 from kashcare.resources r where r.id = v_share.resource_id and r.kind = 'file'
  ) then
    raise exception 'link_unavailable' using errcode = 'P0002';
  end if;
  return query
  select r.file_name, r.mime_type, f.content
  from kashcare.resources r
  join kashcare.resource_files f on f.resource_id = r.id
  where r.tenant_id = v_share.tenant_id and r.id = v_share.resource_id;
end
$$;

-- ---------------------------------------------------------------------------
-- Execute privileges
-- ---------------------------------------------------------------------------
revoke all on function
  kashcare_private.guard_resource(),
  kashcare_private.guard_resource_file(),
  kashcare_private.guard_resource_share(),
  kashcare_private.can_add_resources(uuid),
  kashcare_private.can_edit_resource(uuid, uuid),
  kashcare_private.sniff_resource_type(bytea),
  kashcare_private.clean_file_name(text),
  kashcare_private.optional_text(text),
  kashcare_private.bad_url(text),
  kashcare_private.check_resource_fields(text, text, text, text),
  kashcare_private.usable_resource_share(text, boolean),
  kashcare_private.shares_for_client(uuid, uuid)
from public, anon, authenticated;

revoke all on function
  kashcare.create_resource(uuid, text, text, text, text, text, text, text, bytea),
  kashcare.update_resource(uuid, text, text, text, text, text),
  kashcare.archive_resource(uuid),
  kashcare.restore_resource(uuid),
  kashcare.remove_resource_file(uuid, text),
  kashcare.list_resources(uuid),
  kashcare.resource_storage(uuid),
  kashcare.resource_file(uuid),
  kashcare.share_resource(uuid, uuid, integer),
  kashcare.list_client_resource_shares(uuid, uuid),
  kashcare.revoke_resource_share(uuid)
from public, anon;

grant execute on function
  kashcare.create_resource(uuid, text, text, text, text, text, text, text, bytea),
  kashcare.update_resource(uuid, text, text, text, text, text),
  kashcare.archive_resource(uuid),
  kashcare.restore_resource(uuid),
  kashcare.remove_resource_file(uuid, text),
  kashcare.list_resources(uuid),
  kashcare.resource_storage(uuid),
  kashcare.resource_file(uuid),
  kashcare.share_resource(uuid, uuid, integer),
  kashcare.list_client_resource_shares(uuid, uuid),
  kashcare.revoke_resource_share(uuid)
to authenticated, service_role;

revoke all on function kashcare_resources.open(text), kashcare_resources.file(text) from public;
-- Signed-in users can't call these: staff read resources through the library.
revoke all on function kashcare_resources.open(text), kashcare_resources.file(text) from authenticated;
grant execute on function kashcare_resources.open(text), kashcare_resources.file(text) to anon, service_role;
