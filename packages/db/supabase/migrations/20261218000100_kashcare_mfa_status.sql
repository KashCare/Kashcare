-- MFA status for the signed-in user.
--
-- A user with a verified MFA factor must be at aal2 to act. Until then
-- kashcare_private.my_roles() returns null, so row-level security hides
-- their practices. This function lets the API tell that case apart from
-- "not a member of any practice" and ask for the code instead.
--
-- It reveals only whether the caller's own session still needs the second
-- step. It reads nothing about other users. Additive and safe to re-run.

create or replace function kashcare.mfa_required()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and not kashcare_private.mfa_ok()
$$;

revoke all on function kashcare.mfa_required() from public, anon;
grant execute on function kashcare.mfa_required() to authenticated;

comment on function kashcare.mfa_required() is
  'True when the signed-in user has a verified MFA factor but this session is not yet aal2.';
