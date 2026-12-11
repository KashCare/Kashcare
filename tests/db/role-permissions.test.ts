/**
 * Role permissions inside one practice: clinical content is limited to the
 * care team, admin powers are limited to owners and clinic admins, and the
 * database agrees with the app's permission table (app/lib/permissions.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { affectedAs, asService, asUser, createUser, errorOf, rowsAs, type TestUser } from "./harness";
import { buildWorld, type World } from "./fixtures";
import { can, type Role } from "@/app/lib/permissions";

let w: World;
beforeAll(async () => {
  w = await buildWorld();
});

async function canReadNote(user: TestUser, noteId: string) {
  return (await errorOf(asUser(w.db, user, (tx) => tx.query("select * from kashcare.read_note($1)", [noteId])))) === null;
}

describe("clinical content is limited to the care team", () => {
  it("the note's author can read it through the audited function", async () => {
    const rows = await asUser(w.db, w.users.clin1, async (tx) =>
      (await tx.query<{ content: { subjective: string } }>("select * from kashcare.read_note($1)", [w.ids.noteA])).rows);
    expect(rows[0].content.subjective).toBe("FICTIONAL-NOTE-TEXT-A");
  });

  it.each(["ownerA", "adminA", "clin2", "desk"] as const)("%s cannot read the note", async (who) => {
    expect(await canReadNote(w.users[who], w.ids.noteA)).toBe(false);
    expect(await rowsAs(w.db, w.users[who], "select id from kashcare.notes where id = $1", [w.ids.noteA])).toEqual([]);
  });

  it("nobody can select note content directly, not even the author", async () => {
    expect(await errorOf(asUser(w.db, w.users.clin1, (tx) => tx.query("select content from kashcare.notes")))).toMatch(/permission denied/);
    expect(await errorOf(asUser(w.db, w.users.clin1, (tx) => tx.query("select presenting_concern from kashcare.episodes")))).toMatch(/permission denied/);
  });

  it("a clinician outside the care team cannot see the client", async () => {
    expect(await rowsAs(w.db, w.users.clin2, "select id from kashcare.clients")).toEqual([]);
    expect(await errorOf(asUser(w.db, w.users.clin2, (tx) => tx.query("select * from kashcare.read_client_profile($1)", [w.ids.clientA])))).toBe("not_found");
  });

  it("front desk sees client demographics and schedules, but no episodes", async () => {
    expect(await rowsAs(w.db, w.users.desk, "select id from kashcare.clients")).toHaveLength(1);
    expect(await rowsAs(w.db, w.users.desk, "select id from kashcare.sessions")).toHaveLength(1);
    expect(await rowsAs(w.db, w.users.desk, "select id from kashcare.episodes")).toEqual([]);
    expect(await errorOf(asUser(w.db, w.users.desk, (tx) => tx.query("select * from kashcare.read_episode($1)", [w.ids.episodeA])))).toBe("not_found");
  });

  it("front desk cannot open an episode or write a note", async () => {
    expect(await errorOf(asUser(w.db, w.users.desk, (tx) => tx.query(
      `insert into kashcare.episodes (tenant_id, client_id, primary_clinician_id) values ($1, $2, $3)`,
      [w.tenants.A, w.ids.clientA, w.users.clin1.id])))).toMatch(/row-level security/);
    expect(await errorOf(asUser(w.db, w.users.desk, (tx) => tx.query(
      `insert into kashcare.notes (tenant_id, client_id, episode_id, author_id, content) values ($1, $2, $3, $4, '{"a": "b"}')`,
      [w.tenants.A, w.ids.clientA, w.ids.episodeA, w.users.desk.id])))).toMatch(/row-level security|active clinician/);
  });

  it("a clinician cannot write a note under someone else's name", async () => {
    expect(await errorOf(asUser(w.db, w.users.clin1, (tx) => tx.query(
      `insert into kashcare.notes (tenant_id, client_id, episode_id, author_id, content) values ($1, $2, $3, $4, '{"a": "b"}')`,
      [w.tenants.A, w.ids.clientA, w.ids.episodeA, w.users.clin2.id])))).toMatch(/row-level security/);
  });

  it("campus coordinators see students and sessions but not clinical records", async () => {
    const { db, users, tenants } = w;
    const student = randomUUID();
    await asUser(db, users.coord, (tx) => tx.query(
      "insert into kashcare.clients (id, tenant_id, first_name) values ($1, $2, 'Student')", [student, tenants.C]));
    expect(await rowsAs(db, users.coord, "select id from kashcare.clients")).toHaveLength(1);
    expect(await rowsAs(db, users.coord, "select id from kashcare.notes")).toEqual([]);
    expect(await rowsAs(db, users.coord, "select id from kashcare.invoices")).toEqual([]);
  });
});

describe("signed notes are locked", () => {
  it("the author can edit a draft, sign it, and then nobody can change or delete it", async () => {
    const { db, users, ids } = w;
    expect(await affectedAs(db, users.clin1, `update kashcare.notes set content = '{"subjective": "FICTIONAL-EDITED"}' where id = $1`, [ids.noteA])).toBe(1);
    await asUser(db, users.clin1, (tx) => tx.query("select kashcare.sign_note($1)", [ids.noteA]));

    expect(await affectedAs(db, users.clin1, `update kashcare.notes set content = '{}' where id = $1`, [ids.noteA])).toBe(0);
    expect(await errorOf(asService(db, (tx) => tx.query(`update kashcare.notes set content = '{}' where id = $1`, [ids.noteA])))).toMatch(/note_locked/);
    expect(await errorOf(asUser(db, users.clin1, (tx) => tx.query("select kashcare.soft_delete('notes', $1, 'try to remove')", [ids.noteA])))).toBe("not_found_or_forbidden");
    expect(await errorOf(asUser(db, users.clin1, (tx) => tx.query("select kashcare.sign_note($1)", [ids.noteA])))).toBe("note_already_signed");
  });

  it("users cannot mark a note signed by updating it directly", async () => {
    expect(await errorOf(asUser(w.db, w.users.ownerB, (tx) => tx.query(
      "update kashcare.notes set status = 'signed' where id = $1", [w.ids.noteB])))).toMatch(/permission denied/);
  });
});

describe("team administration", () => {
  it("a clinic admin cannot make anyone an owner", async () => {
    const { db, users, tenants } = w;
    expect(await errorOf(asUser(db, users.adminA, (tx) => tx.query(
      "select kashcare.create_invitation($1, 'new.owner@example.test', '{owner}')", [tenants.A])))).toMatch(/only an owner/);
    expect(await errorOf(asUser(db, users.adminA, (tx) => tx.query(
      "update kashcare.tenant_memberships set roles = '{owner}' where user_id = $1 and tenant_id = $2", [users.clin2.id, tenants.A])))).toMatch(/only an owner/);
  });

  it("nobody can change their own roles", async () => {
    const { db, users, tenants } = w;
    expect(await errorOf(asUser(db, users.adminA, (tx) => tx.query(
      "update kashcare.tenant_memberships set roles = '{clinic_admin,clinician}' where user_id = $1 and tenant_id = $2",
      [users.adminA.id, tenants.A])))).toMatch(/cannot_change_own_membership/);
  });

  it("the last owner cannot be removed", async () => {
    const { db, users, tenants } = w;
    const coOwner = await createUser(db, "co-owner");
    const token = await asUser(db, users.ownerA, async (tx) =>
      (await tx.query<{ t: string }>("select kashcare.create_invitation($1, $2, '{owner}') as t", [tenants.A, coOwner.email])).rows[0].t);
    await asUser(db, coOwner, (tx) => tx.query("select kashcare.accept_invitation($1)", [token]));
    // co-owner removes the original owner: allowed while one owner remains
    expect(await affectedAs(db, coOwner, "update kashcare.tenant_memberships set status = 'suspended' where user_id = $1 and tenant_id = $2", [users.ownerA.id, tenants.A])).toBe(1);
    // the original owner is now suspended and therefore has no access at all
    expect(await rowsAs(db, users.ownerA, "select id from kashcare.clients")).toEqual([]);
    // restore, then check the remaining-owner rule through the service role
    await asService(db, (tx) => tx.query("update kashcare.tenant_memberships set status = 'active' where user_id = $1 and tenant_id = $2", [users.ownerA.id, tenants.A]));
    await asService(db, (tx) => tx.query("update kashcare.tenant_memberships set status = 'removed' where user_id = $1 and tenant_id = $2", [coOwner.id, tenants.A]));
    expect(await errorOf(asService(db, (tx) => tx.query(
      "update kashcare.tenant_memberships set status = 'removed' where user_id = $1 and tenant_id = $2", [users.ownerA.id, tenants.A])))).toMatch(/at least one active owner/);
  });

  it("client and guardian roles are not available in Phase 1", async () => {
    expect(await errorOf(asUser(w.db, w.users.ownerA, (tx) => tx.query(
      "select kashcare.create_invitation($1, 'parent@example.test', '{guardian}')", [w.tenants.A])))).toBe("role_not_available");
  });

  it("campus coordinators exist only in campus practices", async () => {
    expect(await errorOf(asUser(w.db, w.users.ownerA, (tx) => tx.query(
      "select kashcare.create_invitation($1, 'coord@example.test', '{campus_coordinator}')", [w.tenants.A])))).toMatch(/only available to campus/);
  });

  it("invitation tokens are never readable and work once, for the invited email only", async () => {
    const { db, users, tenants } = w;
    expect(await errorOf(asUser(db, users.ownerA, (tx) => tx.query("select token_hash from kashcare.invitations")))).toMatch(/permission denied/);

    const invitee = await createUser(db, "invitee");
    const stranger = await createUser(db, "stranger");
    const token = await asUser(db, users.adminA, async (tx) =>
      (await tx.query<{ t: string }>("select kashcare.create_invitation($1, $2, '{front_desk}') as t", [tenants.A, invitee.email])).rows[0].t);

    expect(await errorOf(asUser(db, stranger, (tx) => tx.query("select kashcare.accept_invitation($1)", [token])))).toBe("invitation_invalid");
    expect(await errorOf(asUser(db, invitee, (tx) => tx.query("select kashcare.accept_invitation($1)", ["wrong-token"])))).toBe("invitation_invalid");
    expect(await errorOf(asUser(db, invitee, (tx) => tx.query("select kashcare.accept_invitation($1)", [token])))).toBeNull();
    expect(await errorOf(asUser(db, invitee, (tx) => tx.query("select kashcare.accept_invitation($1)", [token])))).toBe("invitation_invalid");
  });

  it("only owners and clinic admins can read the audit trail", async () => {
    for (const who of ["clin1", "desk"] as const) {
      expect(await rowsAs(w.db, w.users[who], "select id from kashcare.audit_events")).toEqual([]);
    }
    expect((await rowsAs(w.db, w.users.adminA, "select id from kashcare.audit_events")).length).toBeGreaterThan(0);
  });
});

describe("integrity rules", () => {
  it("a minor's consent must be given by a linked guardian", async () => {
    const { db, users, tenants } = w;
    const minor = randomUUID();
    const guardian = randomUUID();
    await asUser(db, users.desk, async (tx) => {
      await tx.query(
        `insert into kashcare.clients (id, tenant_id, first_name, date_of_birth) values ($1, $2, 'Minor', current_date - interval '12 years')`,
        [minor, tenants.A]);
      await tx.query("insert into kashcare.guardians (id, tenant_id, full_name) values ($1, $2, 'Guardian Testperson')", [guardian, tenants.A]);
    });
    expect(await errorOf(asUser(db, users.desk, (tx) => tx.query(
      `insert into kashcare.consents (tenant_id, client_id, type, status, method) values ($1, $2, 'therapy', 'granted', 'electronic')`,
      [tenants.A, minor])))).toMatch(/guardian_consent_required/);
    expect(await errorOf(asUser(db, users.desk, (tx) => tx.query(
      `insert into kashcare.consents (tenant_id, client_id, type, status, method, given_by, guardian_id)
       values ($1, $2, 'therapy', 'granted', 'electronic', 'guardian', $3)`,
      [tenants.A, minor, guardian])))).toMatch(/not linked/);
    await asUser(db, users.desk, (tx) => tx.query(
      `insert into kashcare.client_guardians (tenant_id, client_id, guardian_id, relationship, has_legal_authority)
       values ($1, $2, $3, 'Parent', true)`, [tenants.A, minor, guardian]));
    expect(await errorOf(asUser(db, users.desk, (tx) => tx.query(
      `insert into kashcare.consents (tenant_id, client_id, type, status, method, given_by, guardian_id)
       values ($1, $2, 'therapy', 'granted', 'electronic', 'guardian', $3)`,
      [tenants.A, minor, guardian])))).toBeNull();
  });

  it("a demo practice can never become real, or a real one demo", async () => {
    expect(await errorOf(asService(w.db, (tx) => tx.query("update kashcare.tenants set is_demo = true where id = $1", [w.tenants.B])))).toMatch(/is_demo/);
  });

  it("PHQ-9 is scored by the database, and only care-team clinicians can record it", async () => {
    const { db, users, tenants, ids } = w;
    const result = randomUUID();
    const phq9 = "00000000-0000-4000-8000-000000000009";
    expect(await errorOf(asUser(db, users.desk, (tx) => tx.query(
      `insert into kashcare.assessment_results (tenant_id, client_id, episode_id, assessment_id, answers)
       values ($1, $2, $3, $4, '[1,1,1,1,1,1,1,1,0]')`, [tenants.A, ids.clientA, ids.episodeA, phq9])))).toMatch(/row-level security|active clinician/);
    await asUser(db, users.clin1, (tx) => tx.query(
      `insert into kashcare.assessment_results (id, tenant_id, client_id, episode_id, assessment_id, answers)
       values ($1, $2, $3, $4, $5, '[2,2,1,1,1,1,1,1,0]')`, [result, tenants.A, ids.clientA, ids.episodeA, phq9]));
    const { rows } = await asService(db, (tx) => tx.query<{ total_score: number; severity_band: string }>(
      "select total_score, severity_band from kashcare.assessment_results where id = $1", [result]));
    expect(rows[0]).toEqual({ total_score: 10, severity_band: "Moderate" });
    expect(await errorOf(asUser(db, users.clin1, (tx) => tx.query(
      `insert into kashcare.assessment_results (tenant_id, client_id, episode_id, assessment_id, answers)
       values ($1, $2, $3, $4, '[4,0,0,0,0,0,0,0,0]')`, [tenants.A, ids.clientA, ids.episodeA, phq9])))).toBe("answer out of range");
  });
});

describe("multi-factor authentication", () => {
  it("a user with MFA set up gets no access until the session passes MFA", async () => {
    const { db, users } = w;
    // Supabase Auth writes this table itself; the test does it as the database owner.
    await db.query("insert into auth.mfa_factors (user_id, status) values ($1, 'verified')", [users.ownerB.id]);
    expect(await rowsAs(db, { ...users.ownerB, aal: "aal1" }, "select id from kashcare.clients")).toEqual([]);
    expect(await rowsAs(db, { ...users.ownerB, aal: "aal2" }, "select id from kashcare.clients")).toHaveLength(1);
  });
});

describe("the app's permission table matches the database", () => {
  // [app role, test user holding exactly that role]
  const cases: [Role, keyof World["users"]][] = [
    ["owner", "ownerA"], ["clinic_admin", "adminA"], ["clinician", "clin2"], ["front_desk", "desk"],
  ];

  it.each(cases)("%s: note content, client list and audit trail", async (role, who) => {
    const user = w.users[who];
    const db = {
      readNote: await canReadNote(user, w.ids.noteB) || (await rowsAs(w.db, user, "select id from kashcare.notes")).length > 0,
      readClients: (await rowsAs(w.db, user, "select id from kashcare.clients")).length > 0,
      readAudit: (await rowsAs(w.db, user, "select id from kashcare.audit_events")).length > 0,
    };
    const app = {
      // clin2 is a clinician but not on any care team, so "team" scope still yields no rows
      readNote: can([role], "note", "read") === "all",
      readClients: can([role], "client", "read") === "all",
      readAudit: can([role], "audit", "read") !== "none",
    };
    expect(db).toEqual(app);
  });
});
