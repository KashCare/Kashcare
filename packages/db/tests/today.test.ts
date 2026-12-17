/**
 * Step 2: the role-aware Today dashboard queries.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { asUser, errorOf, rowsAs, type TestUser } from "./harness";
import { buildWorld, type World } from "./fixtures";

let w: World;
const DAY = "2026-12-20";
let clientC2: string;
let clientNoSession: string;
let missingOverdueSession: string;
let missingRecentSession: string;

const call = (user: TestUser, sql: string, params: unknown[] = []) => asUser(w.db, user, (tx) => tx.query(sql, params));

async function session(clinician: TestUser, client: string, startsAt: string, endsAt: string, episode: string | null = null) {
  const id = randomUUID();
  await call(w.users.desk, "insert into kashcare.sessions (id, tenant_id, clinician_id, starts_at, ends_at) values ($1, $2, $3, $4, $5)", [
    id, w.tenants.A, clinician.id, startsAt, endsAt,
  ]);
  await call(w.users.desk, "insert into kashcare.session_participants (tenant_id, session_id, client_id, episode_id) values ($1, $2, $3, $4)", [
    w.tenants.A, id, client, episode,
  ]);
  return id;
}

beforeAll(async () => {
  w = await buildWorld();
  const { users, tenants, ids } = w;

  // A client of clinician 2, and a client of clinician 1 with an open episode but nothing booked.
  clientC2 = randomUUID();
  clientNoSession = randomUUID();
  await call(users.desk, "insert into kashcare.clients (id, tenant_id, first_name, primary_clinician_id) values ($1, $2, 'Chetan', $3), ($4, $2, 'Nisha', $5)", [
    clientC2, tenants.A, users.clin2.id, clientNoSession, users.clin1.id,
  ]);
  await call(users.clin1, "insert into kashcare.episodes (tenant_id, client_id, primary_clinician_id) values ($1, $2, $3)", [tenants.A, clientNoSession, users.clin1.id]);

  // Both clinicians have sessions on DAY (IST).
  await session(users.clin1, ids.clientA, `${DAY} 04:30Z`, `${DAY} 05:20Z`, ids.episodeA);
  await session(users.clin2, clientC2, `${DAY} 06:00Z`, `${DAY} 06:50Z`);

  // Clinician 1: a past session three days ago and one an hour ago, neither with a note.
  const { rows } = await w.db.query<{ a: string; b: string; c: string; d: string }>(`
    select (now() - interval '3 days')::text as a, (now() - interval '3 days' + interval '50 minutes')::text as b,
           (now() - interval '2 hours')::text as c, (now() - interval '70 minutes')::text as d`);
  missingOverdueSession = await session(users.clin1, ids.clientA, rows[0].a, rows[0].b, ids.episodeA);
  missingRecentSession = await session(users.clin1, ids.clientA, rows[0].c, rows[0].d, ids.episodeA);

  // An issued invoice that is overdue, partly paid. Issued 20 days ago,
  // due 5 days ago, through the billing functions.
  const created = await asUser(w.db, users.desk, (tx) =>
    tx.query<{ id: string }>(
      `select kashcare.create_invoice($1, $2, '[{"description": "Fictional consultation", "amountPaise": 300000}]'::jsonb,
                                      kashcare_private.ist_today() - 5) as id`,
      [tenants.A, ids.clientA]));
  const invoice = created.rows[0].id;
  await call(users.desk, `select kashcare.issue_invoice($1, kashcare_private.ist_today() - 20)`, [invoice]);
  await call(users.desk, `select kashcare.record_payment($1, 100000, 'upi', kashcare_private.ist_today())`, [invoice]);
});

describe("today's sessions", () => {
  it("front desk sees the whole practice's day", async () => {
    const rows = await rowsAs<{ client_name: string; clinician_name: string }>(w.db, w.users.desk, "select * from kashcare.today_sessions($1, $2)", [w.tenants.A, DAY]);
    expect(rows.map((r) => r.client_name)).toEqual(["Asha Testperson", "Chetan"]);
  });

  it("each clinician sees only their own day", async () => {
    const one = await rowsAs<{ client_name: string }>(w.db, w.users.clin1, "select * from kashcare.today_sessions($1, $2)", [w.tenants.A, DAY]);
    const two = await rowsAs<{ client_name: string }>(w.db, w.users.clin2, "select * from kashcare.today_sessions($1, $2)", [w.tenants.A, DAY]);
    expect(one.map((r) => r.client_name)).toEqual(["Asha Testperson"]);
    expect(two.map((r) => r.client_name)).toEqual(["Chetan"]);
  });

  it("is refused to people outside the practice", async () => {
    expect(await errorOf(call(w.users.ownerB, "select * from kashcare.today_sessions($1, $2)", [w.tenants.A, DAY]))).toBe("forbidden");
  });
});

describe("notes to finish", () => {
  it("lists a clinician's drafts and past sessions without a note, overdue first", async () => {
    const rows = await rowsAs<{ note_id: string | null; session_id: string; state: string; overdue: boolean }>(
      w.db, w.users.clin1, "select * from kashcare.note_queue($1)", [w.tenants.A]);
    expect(rows[0]).toMatchObject({ session_id: missingOverdueSession, state: "missing", overdue: true });
    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ session_id: missingRecentSession, state: "missing", overdue: false }),
      expect.objectContaining({ note_id: w.ids.noteA, state: "draft", overdue: false }),
    ]));
  });

  it("is empty for non-clinicians and never includes note text", async () => {
    expect(await rowsAs(w.db, w.users.desk, "select * from kashcare.note_queue($1)", [w.tenants.A])).toEqual([]);
    const rows = await rowsAs(w.db, w.users.clin1, "select * from kashcare.note_queue($1)", [w.tenants.A]);
    expect(JSON.stringify(rows)).not.toContain("FICTIONAL-NOTE-TEXT");
  });

  it("gives owners and admins counts per clinician, and nobody else", async () => {
    const rows = await rowsAs<{ clinician_id: string; unsigned: number; overdue: number; missing: number }>(
      w.db, w.users.adminA, "select * from kashcare.note_backlog($1)", [w.tenants.A]);
    expect(rows.find((r) => r.clinician_id === w.users.clin1.id)).toMatchObject({ unsigned: 1, overdue: 0, missing: 2 });
    expect(rows.find((r) => r.clinician_id === w.users.clin2.id)).toMatchObject({ unsigned: 0, missing: 0 });
    for (const who of ["clin1", "desk"] as const) {
      expect(await errorOf(call(w.users[who], "select * from kashcare.note_backlog($1)", [w.tenants.A]))).toBe("forbidden");
    }
  });
});

describe("consent gaps, follow-ups and overdue payments", () => {
  it("lists active clients missing therapy or data-processing consent, within each role's view", async () => {
    const before = await rowsAs<{ client_id: string; missing: string }>(w.db, w.users.desk, "select client_id, missing::text from kashcare.consent_gaps($1)", [w.tenants.A]);
    expect(before.find((r) => r.client_id === w.ids.clientA)?.missing).toBe("{therapy,data_processing}");

    await call(w.users.desk, "insert into kashcare.consents (tenant_id, client_id, type, status, method) values ($1, $2, 'therapy', 'granted', 'electronic')", [w.tenants.A, w.ids.clientA]);
    const after = await rowsAs<{ client_id: string; missing: string }>(w.db, w.users.desk, "select client_id, missing::text from kashcare.consent_gaps($1)", [w.tenants.A]);
    expect(after.find((r) => r.client_id === w.ids.clientA)?.missing).toBe("{data_processing}");

    const clin2 = await rowsAs<{ client_id: string }>(w.db, w.users.clin2, "select client_id from kashcare.consent_gaps($1)", [w.tenants.A]);
    expect(clin2.map((r) => r.client_id)).toEqual([clientC2]);
  });

  it("flags clients in care with nothing booked", async () => {
    const rows = await rowsAs<{ client_id: string }>(w.db, w.users.clin1, "select client_id from kashcare.follow_ups($1)", [w.tenants.A]);
    expect(rows.map((r) => r.client_id)).toContain(clientNoSession);
    expect(rows.map((r) => r.client_id)).not.toContain(w.ids.clientA); // has a future session
    expect(await rowsAs(w.db, w.users.clin2, "select client_id from kashcare.follow_ups($1)", [w.tenants.A])).toEqual([]);
  });

  it("shows overdue invoices with what has been paid, to billing roles", async () => {
    const rows = await rowsAs<{ total_paise: number; paid_paise: number; days_overdue: number }>(
      w.db, w.users.desk, "select * from kashcare.overdue_invoices($1)", [w.tenants.A]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ total_paise: 300000, paid_paise: 100000, days_overdue: 5 });
    expect(await rowsAs(w.db, w.users.clin2, "select * from kashcare.overdue_invoices($1)", [w.tenants.A])).toEqual([]);
  });
});
