/**
 * Who can do what, as one typed table. Server actions check it before calling
 * the database; the database enforces the same rules again through RLS and
 * its functions (packages/db/supabase/migrations/*_kashcare_rls.sql). Tests in
 * packages/shared/tests/permissions.test.ts and
 * packages/db/tests/role-permissions.test.ts keep
 * the two in step.
 *
 * Scopes, from least to most:
 *   none  - no access
 *   own   - records the user authored or administered
 *   team  - records of clients on the user's care team
 *   all   - every record in the practice
 *
 * Roles combine: a solo practitioner is owner + clinician, and gets the
 * broader scope of the two for each action.
 */

export const ROLES = [
  "owner",
  "clinic_admin",
  "clinician",
  "front_desk",
  "campus_coordinator",
  "client",
  "guardian",
] as const;
export type Role = (typeof ROLES)[number];

export const STAFF_ROLES: readonly Role[] = ["owner", "clinic_admin", "clinician", "front_desk", "campus_coordinator"];

export type TenantType = "solo" | "clinic" | "campus";

export type Resource =
  | "practice"
  | "team"
  | "invitation"
  | "location"
  | "client"
  | "episode"
  | "session"
  | "note"
  | "treatment_plan"
  | "assessment_definition"
  | "assessment_result"
  | "consent"
  | "document"
  | "billing"
  | "library_resource"
  | "resource_share"
  | "contact_preferences"
  | "client_message"
  | "audit";

export type Action = "read" | "create" | "update" | "delete" | "sign";
export type Scope = "none" | "own" | "team" | "all";

type Grants = Partial<Record<Action, Scope>>;
type Matrix = Record<Resource, Partial<Record<Role, Grants>>>;

const R: Grants = { read: "all" };
const RCU: Grants = { read: "all", create: "all", update: "all" };
const RCUD: Grants = { ...RCU, delete: "all" };
const TEAM_RCUD: Grants = { read: "team", create: "team", update: "team", delete: "team" };

/** Mirrors the access table in docs/database/step-1-schema.md, section 4. */
export const PERMISSIONS: Matrix = {
  practice: { owner: { read: "all", update: "all" }, clinic_admin: { read: "all", update: "all" }, clinician: R, front_desk: R, campus_coordinator: R },
  team: { owner: RCU, clinic_admin: RCU, clinician: R, front_desk: R, campus_coordinator: R },
  invitation: { owner: RCU, clinic_admin: RCU },
  location: { owner: RCU, clinic_admin: RCU, clinician: R, front_desk: R, campus_coordinator: R },
  client: {
    owner: RCUD,
    clinic_admin: RCUD,
    clinician: { read: "team", create: "own", update: "team" },
    front_desk: RCU,
    campus_coordinator: RCU,
  },
  // Owners, admins, front desk and coordinators see only episode metadata,
  // through a dedicated function (Step 2), never clinical content.
  episode: { clinician: { read: "team", create: "team", update: "team" } },
  session: { owner: RCU, clinic_admin: RCU, clinician: { read: "team", create: "own", update: "team" }, front_desk: RCU, campus_coordinator: RCU },
  note: { clinician: { read: "team", create: "team", update: "own", delete: "own", sign: "own" } },
  treatment_plan: { clinician: TEAM_RCUD },
  assessment_definition: { owner: RCU, clinic_admin: RCU, clinician: RCU, front_desk: R, campus_coordinator: R },
  assessment_result: { clinician: { read: "team", create: "team", delete: "own" } },
  consent: {
    owner: { read: "all", create: "all" },
    clinic_admin: { read: "all", create: "all" },
    clinician: { read: "team", create: "team" },
    front_desk: { read: "all", create: "all" },
    campus_coordinator: R,
  },
  document: { clinician: { read: "team", create: "team", delete: "team" } },
  billing: { owner: RCU, clinic_admin: RCU, clinician: { read: "team" }, front_desk: RCU },
  // The practice's worksheets, handouts and links. Clinicians change only what they added.
  library_resource: {
    owner: RCUD,
    clinic_admin: RCUD,
    clinician: { read: "all", create: "all", update: "own", delete: "own" },
    front_desk: R,
    campus_coordinator: R,
  },
  // Sharing a resource with a client is clinical: only the client's clinicians.
  resource_share: { clinician: { read: "team", create: "team", delete: "team" } },
  // Whether a client agreed to messages, per channel. Anyone who can see the client.
  contact_preferences: {
    owner: { read: "all", update: "all" },
    clinic_admin: { read: "all", update: "all" },
    clinician: { read: "team", update: "team" },
    front_desk: { read: "all", update: "all" },
    campus_coordinator: { read: "all", update: "all" },
  },
  // Messages to a client. Sending a link also needs the right to that link
  // (billing for payment links, the care team for assessment and resource
  // links), which the database checks. Clinical links are listed only to the care team.
  client_message: {
    owner: { read: "all", create: "all" },
    clinic_admin: { read: "all", create: "all" },
    clinician: { read: "team", create: "team" },
    front_desk: { read: "all", create: "all" },
    campus_coordinator: R,
  },
  audit: { owner: R, clinic_admin: R },
};

const RANK: Record<Scope, number> = { none: 0, own: 1, team: 2, all: 3 };

/** The broadest scope any of `roles` has for `action` on `resource`. */
export function can(roles: readonly Role[], resource: Resource, action: Action): Scope {
  let best: Scope = "none";
  for (const role of roles) {
    const scope = PERMISSIONS[resource][role]?.[action] ?? "none";
    if (RANK[scope] > RANK[best]) best = scope;
  }
  return best;
}

export function allows(roles: readonly Role[], resource: Resource, action: Action, needed: Scope = "own") {
  return RANK[can(roles, resource, action)] >= RANK[needed];
}

/** Roles a member may hand out through an invitation (mirrors create_invitation). */
export function invitableRoles(actorRoles: readonly Role[], tenantType: TenantType): Role[] {
  if (!actorRoles.includes("owner") && !actorRoles.includes("clinic_admin")) return [];
  return STAFF_ROLES.filter((role) => {
    if (role === "owner") return actorRoles.includes("owner");
    if (role === "campus_coordinator") return tenantType === "campus";
    return true;
  });
}

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  clinic_admin: "Clinic admin",
  clinician: "Clinician",
  front_desk: "Front desk",
  campus_coordinator: "Campus coordinator",
  client: "Client",
  guardian: "Guardian",
};

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}
