/**
 * Step 4: recording, confirming and revoking consent; the audit log viewer.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { asUser, errorOf, rowsAs, type TestUser } from "./harness";
import { buildWorld, type World } from "./fixtures";

let w: World;
beforeAll(async () => {
  w = await buildWorld();
});

const call = (user: TestUser, sql: string, params: unknown[] = []) => asUser(w.db, user, (tx) => tx.query(sql, params));

async function newClient(firstName: string, dateOfBirth: string | null = null) {
  const id = randomUUID();
  await call(w.users.desk, "insert into kashcare.clients (id, tenant_id, first_name, date_of_birth, primary_clinician_id) values ($1, $2, $3, $4, $5)", [
    id, w.tenants.A, firstName, dateOfBirth, w.users.clin1.id,
  ]);
  return id;
}

async function record(user: TestUser, client: string, fields: { type?: string; status?: string; method?: string | null; givenBy?: string; guardian?: string | null } = {}) {
  const id = randomUUID();
  await call(user,
    `insert into kashcare.consents (id, tenant_id, client_id, type, status, method, given_by, guardian_id, template_version)
     values ($1, $2, $3, $4, $5, $6, $7, $8, 'therapy-v1')`,
    [id, w.tenants.A, client, fields.type ?? "therapy", fields.status ?? "granted", fields.method === undefined ? "in_person_signature" : fields.method, fields.givenBy ?? "client", fields.guardian ?? null]);
  return id;
}

const status = async (id: string) => (await w.db.query<{ status: string; revoke_reason: string | null }>("select status, revoke_reason from kashcare.consents where id = $1", [id])).rows[0];

describe("recording consent", () => {
  it("front desk and the care team can record consent; other clinicians can't", async () => {
    const client = await newClient("Consent");
    await record(w.users.desk, client, { type: "therapy" });
    await record(w.users.clin1, client, { type: "data_processing" });
    expect(await errorOf(record(w.users.clin2, client, { type: "telehealth" }))).toMatch(/row-level security/);
  });

  it("allows only one live consent per purpose", async () => {
    const client = await newClient("Twice");
    await record(w.users.desk, client);
    expect(await errorOf(record(w.users.desk, client))).toMatch(/consents_one_live_per_type/);
  });

  it("requires a guardian with legal authority for a minor", async () => {
    const minor = await newClient("Minor", "2015-06-01");
    expect(await errorOf(record(w.users.desk, minor))).toMatch(/guardian_consent_required/);

    const [{ g: noAuthority }] = (await call(w.users.desk, "select kashcare.add_client_guardian($1, 'Fictional Uncle', 'Uncle', null, null, false) as g", [minor])).rows as { g: string }[];
    expect(await errorOf(record(w.users.desk, minor, { givenBy: "guardian", guardian: noAuthority }))).toMatch(/legal authority/);

    const [{ g: parent }] = (await call(w.users.desk, "select kashcare.add_client_guardian($1, 'Fictional Parent', 'Mother', null, null, true) as g", [minor])).rows as { g: string }[];
    const id = await record(w.users.desk, minor, { givenBy: "guardian", guardian: parent });
    const [row] = await rowsAs<{ guardian_name: string; given_by: string; recorded_by_name: string }>(w.db, w.users.desk, "select * from kashcare.list_client_consents($1)", [minor]);
    expect(row).toMatchObject({ guardian_name: "Fictional Parent", given_by: "guardian", recorded_by_name: "Test front_desk" });
    expect(id).toBeTruthy();
  });
});

describe("confirming and revoking", () => {
  it("confirms a requested consent once, with a method", async () => {
    const client = await newClient("Pending");
    const id = await record(w.users.desk, client, { status: "pending", method: null });
    await call(w.users.desk, "select kashcare.confirm_consent($1, 'electronic')", [id]);
    expect((await status(id)).status).toBe("granted");
    expect(await errorOf(call(w.users.desk, "select kashcare.confirm_consent($1, 'electronic')", [id]))).toBe("consent_not_pending");
  });

  it("revokes with a reason, is final, and frees the purpose for a new consent", async () => {
    const client = await newClient("Revoke");
    const id = await record(w.users.desk, client);
    expect(await errorOf(call(w.users.clin1, "select kashcare.revoke_consent($1, '')", [id]))).toBe("reason_required");
    expect(await errorOf(call(w.users.clin2, "select kashcare.revoke_consent($1, 'Client asked')", [id]))).toBe("not_found_or_forbidden");

    await call(w.users.clin1, "select kashcare.revoke_consent($1, 'Client asked to stop')", [id]);
    expect(await status(id)).toEqual({ status: "revoked", revoke_reason: "Client asked to stop" });
    expect(await errorOf(call(w.users.desk, "select kashcare.revoke_consent($1, 'again')", [id]))).toBe("consent_already_revoked");

    const audit = (await w.db.query<{ action: string; reason: string }>("select action, reason from kashcare.audit_events where entity_id = $1 and action = 'revoke'", [id])).rows;
    expect(audit).toEqual([{ action: "revoke", reason: "Client asked to stop" }]);

    // Agreeing again is a new record; the revoked one stays as history.
    await record(w.users.desk, client);
    const history = await rowsAs<{ status: string }>(w.db, w.users.desk, "select status from kashcare.list_client_consents($1)", [client]);
    expect(history.map((h) => h.status)).toEqual(["granted", "revoked"]);
  });

  it("can't be changed by direct updates", async () => {
    const client = await newClient("Direct");
    const id = await record(w.users.desk, client);
    expect(await errorOf(call(w.users.desk, "update kashcare.consents set status = 'revoked', revoked_at = now() where id = $1", [id]))).toMatch(/permission denied/);
  });

  it("history is hidden from clinicians outside the care team and other practices", async () => {
    const client = await newClient("Hidden");
    for (const outsider of [w.users.clin2, w.users.ownerB]) {
      expect(await errorOf(call(outsider, "select * from kashcare.list_client_consents($1)", [client]))).toBe("not_found");
    }
  });
});

describe("audit log viewer", () => {
  it("is for owners and clinic admins only", async () => {
    for (const user of [w.users.clin1, w.users.desk, w.users.ownerB]) {
      expect(await errorOf(call(user, "select * from kashcare.list_audit_events($1)", [w.tenants.A]))).toBe("forbidden");
    }
  });

  it("shows who did what to which client, newest first, without any record content", async () => {
    const rows = await rowsAs<{ id: string; action: string; entity_type: string; client_id: string | null; client_code: string | null; actor_name: string | null; changed_fields: string[] | null }>(
      w.db, w.users.adminA, "select * from kashcare.list_audit_events($1, p_client => $2)", [w.tenants.A, w.ids.clientA]);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.client_id === w.ids.clientA && r.client_code === "C-0001")).toBe(true);
    expect(rows.some((r) => r.entity_type === "notes" && r.action === "create" && r.actor_name === "Test clinician")).toBe(true);
    const ids = rows.map((r) => Number(r.id));
    expect([...ids].sort((a, b) => b - a)).toEqual(ids);
    expect(JSON.stringify(rows)).not.toContain("FICTIONAL-NOTE-TEXT-A");
  });

  it("filters by action, record type and person, and pages with p_before", async () => {
    const creates = await rowsAs<{ action: string; entity_type: string }>(w.db, w.users.ownerA, "select * from kashcare.list_audit_events($1, p_action => 'create', p_entity_type => 'clients')", [w.tenants.A]);
    expect(creates.length).toBeGreaterThan(0);
    expect(creates.every((r) => r.action === "create" && r.entity_type === "clients")).toBe(true);

    const mine = await rowsAs<{ actor_id: string }>(w.db, w.users.ownerA, "select * from kashcare.list_audit_events($1, p_actor => $2)", [w.tenants.A, w.users.desk.id]);
    expect(mine.every((r) => r.actor_id === w.users.desk.id)).toBe(true);

    const page1 = await rowsAs<{ id: string }>(w.db, w.users.ownerA, "select * from kashcare.list_audit_events($1, p_limit => 3)", [w.tenants.A]);
    const page2 = await rowsAs<{ id: string }>(w.db, w.users.ownerA, "select * from kashcare.list_audit_events($1, p_limit => 3, p_before => $2)", [w.tenants.A, page1[2].id]);
    expect(page1).toHaveLength(3);
    expect(Number(page2[0].id)).toBeLessThan(Number(page1[2].id));
  });

  it("never shows another practice's events", async () => {
    const rows = await rowsAs<{ id: string }>(w.db, w.users.ownerA, "select * from kashcare.list_audit_events($1, p_limit => 200)", [w.tenants.A]);
    const ids = rows.map((r) => r.id);
    const foreign = (await w.db.query<{ id: string }>("select id::text from kashcare.audit_events where tenant_id <> $1", [w.tenants.A])).rows.map((r) => r.id);
    expect(ids.filter((id) => foreign.includes(String(id)))).toEqual([]);
  });

  it("logs each view and export of the trail", async () => {
    const before = (await w.db.query<{ n: number }>("select count(*)::int as n from kashcare.audit_events where entity_type = 'audit_events' and actor_id = $1", [w.users.adminA.id])).rows[0].n;
    await call(w.users.adminA, "select * from kashcare.list_audit_events($1)", [w.tenants.A]);
    await call(w.users.adminA, "select * from kashcare.list_audit_events($1, p_export => true)", [w.tenants.A]);
    const after = (await w.db.query<{ action: string }>("select action from kashcare.audit_events where entity_type = 'audit_events' and actor_id = $1 order by id", [w.users.adminA.id])).rows;
    expect(after.length - before).toBe(2);
    expect(after.slice(-2).map((r) => r.action)).toEqual(["read", "export"]);
  });
});
