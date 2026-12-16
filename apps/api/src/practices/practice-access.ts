import { allows, isRole, type Action, type Membership, type Resource, type Role, type Scope } from "@kashcare/shared";

import { ApiError, forbidden, notFound } from "../common/api-error.js";
import type { Identity, SqlClient } from "../db/database.js";

type MembershipRow = {
  tenant_id: string;
  roles: string[];
  name: string;
  type: Membership["practiceType"];
  is_demo: boolean;
};

const MEMBERSHIPS_SQL = `
  select m.tenant_id, m.roles::text[] as roles, t.name, t.type::text as type, t.is_demo
    from kashcare.tenant_memberships m
    join kashcare.tenants t on t.id = m.tenant_id
   where m.user_id = $1
     and m.status = 'active'
     and ($2::uuid is null or m.tenant_id = $2::uuid)
   order by t.name`;

const toMembership = (row: MembershipRow): Membership => ({
  practiceId: row.tenant_id,
  practiceName: row.name,
  practiceType: row.type,
  isDemo: row.is_demo,
  roles: row.roles.filter(isRole) as Role[],
});

/** Whether this session still needs the MFA step (see kashcare.mfa_required). */
export async function mfaRequired(sql: SqlClient): Promise<boolean> {
  const { rows } = await sql.query<{ required: boolean }>("select kashcare.mfa_required() as required");
  return rows[0]?.required === true;
}

/** The caller's active practice memberships. Read as the caller, under RLS. */
export async function listMemberships(sql: SqlClient, identity: Identity): Promise<Membership[]> {
  const { rows } = await sql.query<MembershipRow>(MEMBERSHIPS_SQL, [identity.userId, null]);
  return rows.map(toMembership);
}

/**
 * The server-side role check, made before any practice data is read. The
 * database applies the same rules again through RLS and its functions.
 *
 * A practice the caller doesn't belong to looks the same as one that doesn't
 * exist, so ids can't be probed.
 */
export async function requirePermission(
  sql: SqlClient,
  identity: Identity,
  practiceId: string,
  resource: Resource,
  action: Action,
  scope: Scope = "own"
): Promise<Membership> {
  const { rows } = await sql.query<MembershipRow>(MEMBERSHIPS_SQL, [identity.userId, practiceId]);
  const membership = rows[0] ? toMembership(rows[0]) : null;
  if (!membership) {
    // RLS hides every practice until the MFA step is done; say so rather than "not found".
    if (await mfaRequired(sql)) throw new ApiError(401, "mfa_required", "Enter the code from your authenticator app to continue.");
    throw notFound("practice_not_found", "That practice wasn't found.");
  }
  if (!allows(membership.roles, resource, action, scope)) {
    throw forbidden("forbidden", "Your role doesn't allow this.");
  }
  return membership;
}
