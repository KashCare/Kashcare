-- KashCare API connection role.
--
-- The NestJS API (apps/api) connects as kashcare_api. The role has no table
-- or function privileges of its own (NOINHERIT): for every request the API
-- opens a transaction, runs `set local role authenticated` and sets the
-- caller's verified JWT claims, so row-level security and the kashcare.*
-- functions apply exactly as they do for the web app. A query that skipped
-- that step would fail instead of reading data.
--
-- It is not a superuser and cannot bypass RLS. It is never granted
-- service_role. No password is set here: set one in the database (never in a
-- migration) before the API is pointed at it:
--   alter role kashcare_api with password '<generated secret>';
--
-- Safe to re-run.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'kashcare_api') then
    create role kashcare_api with login noinherit nosuperuser nocreatedb nocreaterole nobypassrls noreplication;
  end if;
end
$$;

-- Correct the role only if a setting is wrong. Restating settings that are
-- already right is refused on hosted Supabase, where the migration user is
-- not a superuser.
do $$
declare
  r record;
begin
  select * into r from pg_roles where rolname = 'kashcare_api';
  if r.rolsuper or r.rolcreatedb or r.rolcreaterole or r.rolbypassrls or r.rolreplication or r.rolinherit or not r.rolcanlogin then
    alter role kashcare_api with login noinherit nosuperuser nocreatedb nocreaterole nobypassrls noreplication;
  end if;
end
$$;

grant authenticated to kashcare_api;

comment on role kashcare_api is
  'KashCare API connection role. Holds no privileges itself; switches to authenticated per request so RLS applies.';
