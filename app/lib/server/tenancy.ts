import "server-only";

import { cache } from "react";

import { createClient } from "@/src/lib/supabase/server";
import { allows, isRole, type Action, type Resource, type Role, type Scope, type TenantType } from "@/app/lib/permissions";

/**
 * Server-side view of who the signed-in user is and which practices they
 * belong to. Every server action checks permissions through here BEFORE it
 * calls the database, and the database checks them again (RLS + functions).
 *
 * The app always talks to the database as the signed-in user. The service
 * role key is never used by the app.
 */

export const TENANCY_ENABLED = process.env.NEXT_PUBLIC_KASHCARE_TENANCY === "v1";

export type Membership = {
  tenantId: string;
  tenantName: string;
  tenantType: TenantType;
  isDemo: boolean;
  roles: Role[];
};

export type SessionContext = {
  userId: string;
  email: string | null;
  memberships: Membership[];
};

export class PermissionError extends Error {
  constructor(message = "forbidden") {
    super(message);
    this.name = "PermissionError";
  }
}

export async function db() {
  return (await createClient()).schema("kashcare");
}

type MembershipRow = {
  tenant_id: string;
  roles: string[] | string;
  tenant: { name: string; type: TenantType; is_demo: boolean } | null;
};

function parseRoles(value: string[] | string): Role[] {
  // PostgREST returns enum arrays as JSON arrays; tolerate the "{a,b}" form too.
  const list = Array.isArray(value) ? value : value.replace(/[{}]/g, "").split(",");
  return list.filter(isRole);
}

/** Null when nobody is signed in (or the database isn't configured yet). */
export const getSessionContext = cache(async function getSessionContext(): Promise<SessionContext | null> {
  if (!TENANCY_ENABLED) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;

  const { data: rows, error: membershipError } = await supabase
    .schema("kashcare")
    .from("tenant_memberships")
    .select("tenant_id, roles, tenant:tenants(name, type, is_demo)")
    .eq("user_id", data.user.id)
    .eq("status", "active")
    .returns<MembershipRow[]>();

  if (membershipError) throw membershipError;

  return {
    userId: data.user.id,
    email: data.user.email ?? null,
    memberships: (rows ?? [])
      .filter((row) => row.tenant)
      .map((row) => ({
        tenantId: row.tenant_id,
        tenantName: row.tenant!.name,
        tenantType: row.tenant!.type,
        isDemo: row.tenant!.is_demo,
        roles: parseRoles(row.roles),
      })),
  };
});

/**
 * Throws PermissionError unless the signed-in user's roles in `tenantId`
 * allow `action` on `resource` with at least `scope`.
 */
export async function requirePermission(
  tenantId: string,
  resource: Resource,
  action: Action,
  scope: Scope = "own"
): Promise<{ context: SessionContext; membership: Membership }> {
  const context = await getSessionContext();
  if (!context) throw new PermissionError("not_authenticated");
  const membership = context.memberships.find((m) => m.tenantId === tenantId);
  if (!membership || !allows(membership.roles, resource, action, scope)) {
    throw new PermissionError("forbidden");
  }
  return { context, membership };
}
