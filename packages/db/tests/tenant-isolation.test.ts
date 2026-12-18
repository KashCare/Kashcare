/**
 * Tenant isolation: nobody can read or write another practice's rows, through
 * tables or through functions, and the schema itself refuses cross-practice
 * references.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { affectedAs, asService, asUser, errorOf, rowsAs } from "./harness";
import { buildWorld, type World } from "./fixtures";

let w: World;
beforeAll(async () => {
  w = await buildWorld();
});

// Every tenant-scoped table; each grants SELECT on at least (id, tenant_id).
const TENANT_TABLES = [
  "tenant_memberships", "invitations", "locations", "clients", "guardians", "client_guardians",
  "episodes", "episode_assignments", "sessions", "session_participants", "notes", "note_goal_links",
  "treatment_plans", "treatment_goals", "assessment_results", "documents", "consents", "resources",
  "invoices", "invoice_items", "payments", "audit_events",
];

describe("tenant isolation", () => {
  it.each(TENANT_TABLES)("%s: every user only ever sees rows of their own practices", async (table) => {
    const { users, tenants } = w;
    const memberOf: Record<string, string[]> = {
      ownerA: [tenants.A], adminA: [tenants.A], clin1: [tenants.A], clin2: [tenants.A], desk: [tenants.A],
      ownerB: [tenants.B], ownerC: [tenants.C], coord: [tenants.C],
    };
    for (const [name, user] of Object.entries(users)) {
      const rows = await rowsAs<{ tenant_id: string }>(w.db, user, `select tenant_id from kashcare.${table}`);
      const foreign = rows.filter((r) => !memberOf[name].includes(r.tenant_id));
      expect(foreign, `${name} saw another practice's ${table}`).toEqual([]);
    }
  });

  it("practices themselves are only visible to their members", async () => {
    const rows = await rowsAs<{ id: string }>(w.db, w.users.ownerB, "select id from kashcare.tenants");
    expect(rows.map((r) => r.id)).toEqual([w.tenants.B]);
  });

  it("profiles of people in other practices are hidden", async () => {
    const rows = await rowsAs<{ id: string }>(w.db, w.users.ownerB, "select id from kashcare.profiles");
    expect(rows.map((r) => r.id)).toEqual([w.users.ownerB.id]);
  });

  it("the solo practitioner can see their own data (sanity check)", async () => {
    const clients = await rowsAs(w.db, w.users.ownerB, "select id from kashcare.clients");
    const notes = await rowsAs(w.db, w.users.ownerB, "select id from kashcare.notes");
    expect(clients).toHaveLength(1);
    expect(notes).toHaveLength(1);
  });

  it("cannot insert rows into another practice", async () => {
    const { db, users, tenants, ids } = w;
    const attempts = [
      `insert into kashcare.clients (tenant_id, first_name, primary_clinician_id) values ('${tenants.A}', 'X', '${users.ownerB.id}')`,
      `insert into kashcare.locations (tenant_id, name) values ('${tenants.A}', 'X')`,
      `insert into kashcare.sessions (tenant_id, clinician_id, starts_at, ends_at)
         values ('${tenants.A}', '${users.ownerB.id}', now(), now() + interval '1 hour')`,
      `insert into kashcare.notes (tenant_id, client_id, episode_id, author_id, content)
         values ('${tenants.A}', '${ids.clientA}', '${ids.episodeA}', '${users.ownerB.id}', '{"x": "y"}')`,
      `insert into kashcare.invoices (tenant_id, client_id) values ('${tenants.A}', '${ids.clientA}')`,
      `insert into kashcare.consents (tenant_id, client_id, type, status, method)
         values ('${tenants.A}', '${ids.clientA}', 'therapy', 'granted', 'electronic')`,
    ];
    for (const sql of attempts) {
      expect(await errorOf(asUser(db, users.ownerB, (tx) => tx.query(sql))), sql).toMatch(
        /row-level security|violates|must be an active clinician|permission denied/
      );
    }
  });

  it("cannot update another practice's rows (RLS hides them, so nothing changes)", async () => {
    const { db, users, tenants, ids } = w;
    expect(await affectedAs(db, users.ownerB, "update kashcare.tenants set name = 'Hijacked' where id = $1", [tenants.A])).toBe(0);
    expect(await affectedAs(db, users.ownerB, "update kashcare.clients set first_name = 'Hijacked' where id = $1", [ids.clientA])).toBe(0);
    expect(await affectedAs(db, users.ownerB, "update kashcare.notes set content = '{}' where id = $1", [ids.noteA])).toBe(0);
    // Invoices can't be written directly at all, and the billing functions don't find another practice's.
    expect(await errorOf(affectedAs(db, users.ownerB, "update kashcare.invoices set notes = 'x' where id = $1", [ids.invoiceA]))).toMatch(/permission denied/);
    expect(await errorOf(asUser(db, users.ownerB, (tx) => tx.query("select kashcare.issue_invoice($1)", [ids.invoiceA])))).toBe("invoice_not_found");
  });

  it("audited read functions refuse another practice's records", async () => {
    const { db, users, ids } = w;
    for (const [fn, id] of [
      ["read_client_profile", ids.clientA],
      ["read_episode", ids.episodeA],
      ["read_note", ids.noteA],
      ["list_episode_notes", ids.episodeA],
    ] as const) {
      expect(await errorOf(asUser(db, users.ownerB, (tx) => tx.query(`select * from kashcare.${fn}($1)`, [id])))).toBe("not_found");
    }
  });

  it("soft delete and sign refuse another practice's records", async () => {
    const { db, users, ids } = w;
    expect(await errorOf(asUser(db, users.ownerB, (tx) =>
      tx.query("select kashcare.soft_delete('clients', $1, 'testing isolation')", [ids.clientA])))).toBe("not_found_or_forbidden");
    expect(await errorOf(asUser(db, users.ownerB, (tx) =>
      tx.query("select kashcare.sign_note($1)", [ids.noteA])))).toBe("not_found_or_forbidden");
  });

  it("cannot invite people into another practice", async () => {
    const { db, users, tenants } = w;
    expect(await errorOf(asUser(db, users.ownerB, (tx) =>
      tx.query("select kashcare.create_invitation($1, 'someone@example.test', '{clinician}')", [tenants.A])))).toBe("forbidden");
  });

  it("the schema refuses cross-practice references, even for the service role", async () => {
    const { db, tenants, ids, users } = w;
    const error = await errorOf(asService(db, (tx) =>
      tx.query(
        `insert into kashcare.episodes (tenant_id, client_id, primary_clinician_id) values ($1, $2, $3)`,
        [tenants.B, ids.clientA, users.ownerB.id]
      )));
    // refused either by the "client must be active in this practice" guard or the composite key
    expect(error).toMatch(/foreign key|client_not_active/);

    const noteError = await errorOf(asService(db, (tx) =>
      tx.query(
        `insert into kashcare.notes (tenant_id, client_id, episode_id, author_id) values ($1, $2, $3, $4)`,
        [tenants.B, ids.clientB, ids.episodeA, users.ownerB.id]
      )));
    expect(noteError).toMatch(/foreign key/);
  });

  it("anon can read nothing and call nothing", async () => {
    const { db } = w;
    expect(await errorOf(asService(db, async () => undefined))).toBeNull();
    const { asAnon } = await import("./harness");
    for (const table of ["tenants", "clients", "notes", "audit_events", "assessments"]) {
      expect(await errorOf(asAnon(db, (tx) => tx.query(`select 1 from kashcare.${table}`)))).toMatch(/permission denied/);
    }
    expect(await errorOf(asAnon(db, (tx) => tx.query("select kashcare.read_note($1)", [randomUUID()])))).toMatch(/permission denied/);
  });
});
