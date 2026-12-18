import { describe, expect, it } from "vitest";
import { allows, can, invitableRoles, PERMISSIONS, ROLES, type Resource } from "../src/permissions.js";

const CLINICAL: Resource[] = ["episode", "note", "treatment_plan", "assessment_result", "document"];

describe("permission table", () => {
  it("keeps clinical content away from every non-clinician role", () => {
    for (const resource of CLINICAL) {
      for (const role of ["owner", "clinic_admin", "front_desk", "campus_coordinator", "client", "guardian"] as const) {
        expect(can([role], resource, "read"), `${role} reading ${resource}`).toBe("none");
      }
    }
  });

  it("never gives clinicians practice-wide clinical access", () => {
    for (const resource of CLINICAL) {
      expect(["none", "own", "team"]).toContain(can(["clinician"], resource, "read"));
    }
  });

  it("gives client and guardian roles nothing in Phase 1", () => {
    for (const resource of Object.keys(PERMISSIONS) as Resource[]) {
      for (const action of ["read", "create", "update", "delete", "sign"] as const) {
        expect(can(["client"], resource, action)).toBe("none");
        expect(can(["guardian"], resource, action)).toBe("none");
      }
    }
  });

  it("lets only the author sign or delete a note", () => {
    expect(can(["clinician"], "note", "sign")).toBe("own");
    expect(can(["clinician"], "note", "delete")).toBe("own");
    expect(can(["owner", "clinic_admin"], "note", "sign")).toBe("none");
  });

  it("limits the audit trail to owners and clinic admins", () => {
    for (const role of ROLES) {
      const expected = role === "owner" || role === "clinic_admin" ? "all" : "none";
      expect(can([role], "audit", "read")).toBe(expected);
    }
    for (const action of ["create", "update", "delete"] as const) {
      expect(can(["owner"], "audit", action)).toBe("none");
    }
  });

  it("combines roles by taking the broadest scope", () => {
    // a solo practitioner is owner + clinician
    expect(can(["owner", "clinician"], "note", "read")).toBe("team");
    expect(can(["owner", "clinician"], "client", "read")).toBe("all");
    expect(allows(["clinician"], "client", "read", "all")).toBe(false);
    expect(allows(["front_desk"], "client", "read", "all")).toBe(true);
  });

  it("lets front desk run billing and scheduling but not clinical work", () => {
    expect(can(["front_desk"], "billing", "create")).toBe("all");
    expect(can(["front_desk"], "session", "update")).toBe("all");
    expect(can(["front_desk"], "note", "create")).toBe("none");
  });
});

describe("invitableRoles", () => {
  it("lets owners invite owners, but not clinic admins", () => {
    expect(invitableRoles(["owner"], "clinic")).toContain("owner");
    expect(invitableRoles(["clinic_admin"], "clinic")).not.toContain("owner");
  });

  it("offers campus coordinators only to campus practices", () => {
    expect(invitableRoles(["owner"], "campus")).toContain("campus_coordinator");
    expect(invitableRoles(["owner"], "clinic")).not.toContain("campus_coordinator");
  });

  it("never offers client or guardian roles, and nothing to non-admins", () => {
    expect(invitableRoles(["owner"], "campus")).not.toEqual(expect.arrayContaining(["client"]));
    expect(invitableRoles(["owner"], "campus")).not.toEqual(expect.arrayContaining(["guardian"]));
    expect(invitableRoles(["clinician"], "clinic")).toEqual([]);
    expect(invitableRoles(["front_desk"], "clinic")).toEqual([]);
  });
  it("lets every staff role read the resource library, but only clinicians share with clients", () => {
    for (const role of ["owner", "clinic_admin", "clinician", "front_desk", "campus_coordinator"] as const) {
      expect(can([role], "library_resource", "read")).toBe("all");
    }
    expect(can(["front_desk"], "library_resource", "create")).toBe("none");
    expect(can(["clinician"], "library_resource", "update")).toBe("own");
    expect(can(["clinic_admin"], "library_resource", "delete")).toBe("all");
    for (const role of ["owner", "clinic_admin", "front_desk", "campus_coordinator", "client", "guardian"] as const) {
      expect(can([role], "resource_share", "read"), role).toBe("none");
    }
    expect(can(["clinician"], "resource_share", "create")).toBe("team");
  });
  it("lets anyone who sees a client record their message preferences; clients and guardians get nothing", () => {
    for (const role of ["owner", "clinic_admin", "front_desk", "campus_coordinator"] as const) {
      expect(can([role], "contact_preferences", "update"), role).toBe("all");
    }
    expect(can(["clinician"], "contact_preferences", "update")).toBe("team");
    expect(can(["campus_coordinator"], "client_message", "create")).toBe("none");
    expect(can(["clinician"], "client_message", "create")).toBe("team");
    for (const role of ["client", "guardian"] as const) {
      expect(can([role], "contact_preferences", "read")).toBe("none");
      expect(can([role], "client_message", "read")).toBe("none");
    }
  });
});
