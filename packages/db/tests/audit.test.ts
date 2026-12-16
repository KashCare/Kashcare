/**
 * Audit trail: writes and audited reads create events, events never contain
 * values, and the trail cannot be changed by anyone.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { asService, asUser, errorOf } from "./harness";
import { buildWorld, type World } from "./fixtures";

let w: World;
beforeAll(async () => {
  w = await buildWorld();
});

type AuditRow = {
  id: number;
  tenant_id: string;
  actor_id: string | null;
  actor_roles: string[] | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  reason: string | null;
  changed_fields: string[] | null;
  ip: string | null;
};

async function eventsFor(entityId: string) {
  const { rows } = await w.db.query<AuditRow>(
    "select *, actor_roles::text[] as actor_roles from kashcare.audit_events where entity_id = $1 order by id", [entityId]);
  return rows;
}

describe("audit events are created", () => {
  it("for creating and updating a client, with field names but never values", async () => {
    const { db, users, tenants } = w;
    const client = randomUUID();
    await asUser(db, users.desk, (tx) => tx.query(
      "insert into kashcare.clients (id, tenant_id, first_name, phone) values ($1, $2, 'FICTIONAL-NAME', '+919999900000')",
      [client, tenants.A]));
    await asUser(db, users.desk, (tx) => tx.query(
      "update kashcare.clients set phone = '+918888800000', referral_source = 'FICTIONAL-REFERRER' where id = $1", [client]));

    const events = await eventsFor(client);
    expect(events.map((e) => e.action)).toEqual(["create", "update"]);
    expect(events[0]).toMatchObject({ tenant_id: tenants.A, actor_id: users.desk.id, actor_roles: ["front_desk"], entity_type: "clients" });
    expect(events[1].changed_fields).toEqual(["phone", "referral_source"]);

    const serialized = JSON.stringify(events);
    for (const value of ["FICTIONAL-NAME", "9999900000", "8888800000", "FICTIONAL-REFERRER"]) {
      expect(serialized).not.toContain(value);
    }
  });

  it("for every audited read of clinical content", async () => {
    const { db, users, ids } = w;
    const before = (await eventsFor(ids.noteA)).filter((e) => e.action === "read").length;
    await asUser(db, users.clin1, (tx) => tx.query("select * from kashcare.read_note($1)", [ids.noteA]));
    await asUser(db, users.clin1, (tx) => tx.query("select * from kashcare.list_episode_notes($1)", [ids.episodeA]));
    const reads = (await eventsFor(ids.noteA)).filter((e) => e.action === "read");
    expect(reads.length - before).toBe(2);
    expect(reads.at(-1)).toMatchObject({ actor_id: users.clin1.id, entity_type: "notes" });

    await asUser(db, users.clin1, (tx) => tx.query("select * from kashcare.read_episode($1)", [ids.episodeA]));
    expect((await eventsFor(ids.episodeA)).some((e) => e.action === "read")).toBe(true);
  });

  it("for a refused read, nothing is logged as read", async () => {
    const { db, users, ids } = w;
    const before = (await eventsFor(ids.noteA)).length;
    await errorOf(asUser(db, users.desk, (tx) => tx.query("select * from kashcare.read_note($1)", [ids.noteA])));
    expect((await eventsFor(ids.noteA)).length).toBe(before);
  });

  it("for signing a note, without recording its content", async () => {
    const { db, users, ids } = w;
    await asUser(db, users.ownerB, (tx) => tx.query("select kashcare.sign_note($1)", [ids.noteB]));
    const events = await eventsFor(ids.noteB);
    expect(events.map((e) => e.action)).toEqual(["create", "sign"]);
    expect(JSON.stringify(events)).not.toContain("FICTIONAL-NOTE-TEXT-B");
  });

  it("for soft deletes, with the reason", async () => {
    const { db, users, tenants } = w;
    const client = randomUUID();
    await asUser(db, users.desk, (tx) => tx.query(
      "insert into kashcare.clients (id, tenant_id, first_name) values ($1, $2, 'Duplicate')", [client, tenants.A]));
    expect(await errorOf(asUser(db, users.desk, (tx) =>
      tx.query("select kashcare.soft_delete('clients', $1, 'Duplicate record')", [client])))).toBe("not_found_or_forbidden");
    await asUser(db, users.adminA, (tx) => tx.query("select kashcare.soft_delete('clients', $1, 'Duplicate record')", [client]));

    const last = (await eventsFor(client)).at(-1)!;
    expect(last).toMatchObject({ action: "delete", actor_id: users.adminA.id, reason: "Duplicate record" });
    // the row still exists (soft delete) but is hidden from normal reads
    const { rows } = await w.db.query("select deleted_at from kashcare.clients where id = $1", [client]);
    expect(rows).toHaveLength(1);
    expect(await asUser(db, users.desk, async (tx) => (await tx.query("select id from kashcare.clients where id = $1", [client])).rows)).toEqual([]);
  });

  it("for sign-in, once per practice, with IP and user agent", async () => {
    const { db, users } = w;
    const count = await asUser(db, users.clin1, async (tx) =>
      (await tx.query<{ n: number }>("select kashcare.log_login('203.0.113.7', 'Test Browser') as n")).rows[0].n);
    expect(count).toBe(1);
    const { rows } = await db.query<AuditRow & { user_agent: string }>(
      "select * from kashcare.audit_events where action = 'login' and actor_id = $1", [users.clin1.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ ip: "203.0.113.7", user_agent: "Test Browser", tenant_id: w.tenants.A });
  });
});

describe("the audit trail is append-only", () => {
  it("signed-in users cannot insert, update or delete events", async () => {
    const { db, users, tenants } = w;
    expect(await errorOf(asUser(db, users.ownerA, (tx) => tx.query(
      "insert into kashcare.audit_events (tenant_id, action, entity_type) values ($1, 'read', 'x')", [tenants.A])))).toMatch(/permission denied/);
    expect(await errorOf(asUser(db, users.ownerA, (tx) => tx.query("update kashcare.audit_events set reason = 'x'")))).toMatch(/permission denied/);
    expect(await errorOf(asUser(db, users.ownerA, (tx) => tx.query("delete from kashcare.audit_events")))).toMatch(/permission denied/);
  });

  it("the service role cannot update, delete or truncate events", async () => {
    const { db } = w;
    expect(await errorOf(asService(db, (tx) => tx.query("update kashcare.audit_events set reason = 'x'")))).toMatch(/append-only/);
    expect(await errorOf(asService(db, (tx) => tx.query("delete from kashcare.audit_events")))).toMatch(/append-only/);
    expect(await errorOf(asService(db, (tx) => tx.query("truncate kashcare.audit_events")))).toMatch(/append-only/);
  });

  it("even the database owner cannot update or delete events", async () => {
    expect(await errorOf(w.db.query("delete from kashcare.audit_events"))).toMatch(/append-only/);
  });

  it("users cannot write audit events through private helpers", async () => {
    expect(await errorOf(asUser(w.db, w.users.ownerA, (tx) => tx.query(
      "select kashcare_private.log_event($1, 'read', 'notes', null)", [w.tenants.A])))).toMatch(/permission denied/);
  });
});
