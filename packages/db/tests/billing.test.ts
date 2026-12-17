/**
 * Billing, part 1: invoices from sessions, payments recorded by hand.
 * Written only through functions; numbered on issue without gaps; totals and
 * GST calculated in the database; issued invoices can't change; mistakes are
 * voided or reversed with a reason, never edited or deleted.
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
const one = async <T = Record<string, unknown>>(user: TestUser, sql: string, params: unknown[] = []) =>
  (await rowsAs<T>(w.db, user, sql, params))[0];

/** A fictional client of clinician 1 with sessions some days ago. */
async function clientWithSessions(sessions: { daysAgo: number; status?: string; fee?: number | null; kind?: string }[]) {
  const client = randomUUID();
  await call(w.users.desk, "insert into kashcare.clients (id, tenant_id, first_name, last_name, primary_clinician_id) values ($1, $2, 'Fictional', 'Payer', $3)", [
    client, w.tenants.A, w.users.clin1.id,
  ]);
  const ids: string[] = [];
  for (const s of sessions) {
    const id = randomUUID();
    await call(w.users.desk,
      `insert into kashcare.sessions (id, tenant_id, clinician_id, starts_at, ends_at, status, fee_paise, kind)
       values ($1, $2, $3, now() - make_interval(days => $4), now() - make_interval(days => $4) + interval '50 minutes', $5, $6, $7)`,
      [id, w.tenants.A, w.users.clin1.id, s.daysAgo, s.status ?? "completed", s.fee === undefined ? 200000 : s.fee, s.kind ?? "individual"]);
    await call(w.users.desk, "insert into kashcare.session_participants (tenant_id, session_id, client_id) values ($1, $2, $3)", [w.tenants.A, id, client]);
    ids.push(id);
  }
  return { client, sessions: ids };
}

const lines = (...items: unknown[]) => JSON.stringify(items);
const createInvoice = (client: string, items: unknown[], user = w.users.desk) =>
  one<{ id: string }>(user, "select kashcare.create_invoice($1, $2, $3::jsonb) as id", [w.tenants.A, client, lines(...items)]).then((r) => r.id);
const issue = (invoice: string, user = w.users.desk) =>
  one<{ n: string }>(user, "select kashcare.issue_invoice($1) as n", [invoice]).then((r) => r.n);
const invoice = (id: string) =>
  one<Record<string, unknown>>(w.users.ownerA, "select * from kashcare.invoices where id = $1", [id]);
const pay = (invoiceId: string, amount: number, user = w.users.desk) =>
  one<{ id: string }>(user, "select kashcare.record_payment($1, $2, 'upi', kashcare_private.ist_today(), 'FICTIONAL-UTR') as id", [invoiceId, amount]).then((r) => r.id);

async function setGst(on: boolean, state = "29") {
  await call(w.users.ownerA, "select kashcare.update_billing_settings($1, $2, $3, $4, $5, $6, $7, 7, 200000)", [
    w.tenants.A, "Fictional Clinic A LLP", "1 Fictional Road, Bengaluru", on ? `${state}ABCDE1234F1Z5` : null, state, on ? "999312" : null, on,
  ]);
}

describe("writing invoices", () => {
  it("can't be done directly, only through the billing functions", async () => {
    const { client } = await clientWithSessions([]);
    expect(await errorOf(call(w.users.desk, "insert into kashcare.invoices (tenant_id, client_id) values ($1, $2)", [w.tenants.A, client]))).toMatch(/permission denied/);
    expect(await errorOf(call(w.users.ownerA, "update kashcare.invoices set total_paise = 0 where id = $1", [w.ids.invoiceA]))).toMatch(/permission denied/);
    expect(await errorOf(call(w.users.desk, "update kashcare.payments set amount_paise = 1"))).toMatch(/permission denied/);
    expect(await errorOf(call(w.users.desk, "delete from kashcare.invoice_items"))).toMatch(/permission denied/);
  });

  it("is for owners, admins and front desk; clinicians and other practices are refused", async () => {
    const { client } = await clientWithSessions([{ daysAgo: 3 }]);
    for (const user of [w.users.clin1, w.users.ownerB, w.users.coord]) {
      expect(await errorOf(createInvoice(client, [{ description: "Fictional", amountPaise: 100 }], user))).toBe("client_not_found");
    }
    for (const user of [w.users.ownerA, w.users.adminA, w.users.desk]) {
      expect(await createInvoice(client, [{ description: "Fictional", amountPaise: 100 }], user)).toMatch(/^[0-9a-f-]{36}$/);
    }
  });

  it("turns sessions into lines with the session's fee and no clinical detail", async () => {
    const { client, sessions } = await clientWithSessions([{ daysAgo: 5 }, { daysAgo: 3, status: "no_show", fee: 100000 }, { daysAgo: 2, kind: "group", fee: null }]);
    const unbilled = await rowsAs<{ session_id: string; fee_paise: number; description: string }>(w.db, w.users.desk,
      "select * from kashcare.unbilled_sessions($1, $2)", [w.tenants.A, client]);
    expect(unbilled.map((s) => s.session_id).sort()).toEqual([...sessions].sort());
    const id = await createInvoice(client, sessions.map((sessionId) => ({ sessionId })));
    const detail = (await one<{ d: { lines: { description: string; amountPaise: number }[]; subtotalPaise: number; number: string | null; status: string } }>(
      w.users.desk, "select kashcare.invoice_detail($1) as d", [id])).d;
    expect(detail.status).toBe("draft");
    expect(detail.number).toBeNull();
    expect(detail.lines.map((l) => l.description)).toEqual([
      expect.stringMatching(/^Individual session, \d{1,2} \w{3} \d{4}$/),
      expect.stringMatching(/^Individual session \(missed\), /),
      expect.stringMatching(/^Group session, /),
    ]);
    // A group session without its own fee takes the practice's default (0 here), to be set on the draft.
    expect(detail.lines.map((l) => l.amountPaise)).toEqual([200000, 100000, 0]);
    expect(detail.subtotalPaise).toBe(300000);
    // Once on a draft, the sessions are no longer unbilled; clinicians see none.
    expect(await rowsAs(w.db, w.users.desk, "select * from kashcare.unbilled_sessions($1, $2)", [w.tenants.A, client])).toEqual([]);
    expect(await rowsAs(w.db, w.users.clin1, "select * from kashcare.unbilled_sessions($1, $2)", [w.tenants.A, client])).toEqual([]);
  });

  it("refuses sessions that aren't this client's, aren't over, or are already billed", async () => {
    const { client, sessions } = await clientWithSessions([{ daysAgo: 4 }, { daysAgo: -2, status: "scheduled" }]);
    const other = await clientWithSessions([{ daysAgo: 4 }]);
    expect(await errorOf(createInvoice(client, [{ sessionId: other.sessions[0] }]))).toBe("session_not_billable");
    expect(await errorOf(createInvoice(client, [{ sessionId: sessions[1] }]))).toBe("session_not_billable");
    expect(await errorOf(createInvoice(client, [{ sessionId: sessions[0] }, { sessionId: sessions[0] }]))).toBe("invoice_lines_invalid");
    await createInvoice(client, [{ sessionId: sessions[0] }]);
    expect(await errorOf(createInvoice(client, [{ sessionId: sessions[0] }]))).toBe("session_already_billed");
  });

  it("checks every line", async () => {
    const { client } = await clientWithSessions([]);
    for (const bad of [
      [],
      [{ description: "" , amountPaise: 100 }],
      [{ description: "x".repeat(201), amountPaise: 100 }],
      [{ description: "Fictional", amountPaise: -1 }],
      [{ description: "Fictional", amountPaise: 1.5 }],
      [{ description: "Fictional", amountPaise: 10000001 }],
      [{ description: "Fictional" }],
      [{ sessionId: "not-a-uuid" }],
      ["just text"],
    ]) {
      expect(await errorOf(createInvoice(client, bad)), JSON.stringify(bad)).toBe("invoice_lines_invalid");
    }
  });

  it("edits a draft: lines, waived lines, due date and notes", async () => {
    const { client, sessions } = await clientWithSessions([{ daysAgo: 6 }, { daysAgo: 4 }]);
    const id = await createInvoice(client, [{ sessionId: sessions[0] }]);
    await call(w.users.desk, "select kashcare.update_invoice_draft($1, $2::jsonb, kashcare_private.ist_today() + 10, 'Fictional note')", [
      id, lines({ sessionId: sessions[0], amountPaise: 180000 }, { sessionId: sessions[1], waived: true }, { description: "Fictional worksheet pack", amountPaise: 50000 }),
    ]);
    const row = await invoice(id);
    expect(row.subtotal_paise).toBe(230000);
    expect(row.total_paise).toBe(230000);
    expect(row.notes).toBe("Fictional note");
  });
});

describe("issuing", () => {
  it("numbers invoices on issue, per financial year, without gaps", async () => {
    const { client } = await clientWithSessions([]);
    const a = await createInvoice(client, [{ description: "Fictional A", amountPaise: 1000 }]);
    const discarded = await createInvoice(client, [{ description: "Fictional B", amountPaise: 1000 }]);
    const c = await createInvoice(client, [{ description: "Fictional C", amountPaise: 1000 }]);
    await call(w.users.desk, "select kashcare.discard_invoice_draft($1)", [discarded]);
    const first = await issue(c);
    const second = await issue(a);
    const fy = (await one<{ fy: string }>(w.users.desk, "select kashcare_private.financial_year(kashcare_private.ist_today()) as fy")).fy;
    expect(first).toMatch(new RegExp(`^INV/${fy}/\\d{5}$`));
    expect(Number(second.slice(-5))).toBe(Number(first.slice(-5)) + 1);
    expect((await invoice(discarded)).number).toBeNull();
    expect(await errorOf(issue(discarded))).toBe("invoice_not_draft");
  });

  it("works out the financial year from April to March", async () => {
    const fy = (day: string) => one<{ fy: string }>(w.users.desk, "select kashcare_private.financial_year($1::date) as fy", [day]).then((r) => r.fy);
    expect(await fy("2027-03-31")).toBe("26-27");
    expect(await fy("2027-04-01")).toBe("27-28");
    expect(await fy("2099-12-31")).toBe("99-00");
  });

  it("records the practice's and client's details, sets the due date, and then nothing can change", async () => {
    const { client, sessions } = await clientWithSessions([{ daysAgo: 2 }]);
    const id = await createInvoice(client, [{ sessionId: sessions[0] }]);
    await issue(id);
    const row = await invoice(id);
    expect(row).toMatchObject({ status: "issued", bill_to_name: "Fictional Payer", seller_name: expect.any(String) });
    expect(row.bill_to_code).toMatch(/\S/);
    const days = (await one<{ d: number }>(w.users.desk, "select ($1::date - $2::date) as d", [row.due_on, row.issued_on])).d;
    expect(days).toBe(7);
    expect(await errorOf(call(w.users.desk, "select kashcare.update_invoice_draft($1, $2::jsonb, null, null)", [id, lines({ description: "Changed", amountPaise: 1 })]))).toBe("invoice_not_draft");
    expect(await errorOf(call(w.users.desk, "select kashcare.discard_invoice_draft($1)", [id]))).toBe("invoice_not_draft");
    // Even the database owner's direct edits are refused once issued.
    expect(await errorOf(w.db.query("update kashcare.invoices set total_paise = 1, subtotal_paise = 1 where id = $1", [id]))).toBe("invoice_issued_locked");
    expect(await errorOf(w.db.query("delete from kashcare.invoice_items where invoice_id = $1", [id]))).toBe("invoice_issued_locked");
  });

  it("refuses empty invoices and dates in the future or over 30 days back", async () => {
    const { client } = await clientWithSessions([]);
    const zero = await createInvoice(client, [{ description: "Fictional free session", amountPaise: 150000, waived: true }]);
    expect(await errorOf(issue(zero))).toBe("invoice_empty");
    const id = await createInvoice(client, [{ description: "Fictional", amountPaise: 1000 }]);
    expect(await errorOf(call(w.users.desk, "select kashcare.issue_invoice($1, kashcare_private.ist_today() + 1)", [id]))).toBe("issue_date_invalid");
    expect(await errorOf(call(w.users.desk, "select kashcare.issue_invoice($1, kashcare_private.ist_today() - 31)", [id]))).toBe("issue_date_invalid");
  });
});

describe("GST", () => {
  it("is off by default, and needs the practice's full details to turn on", async () => {
    expect((await one<{ gst_enabled: boolean }>(w.users.ownerA, "select gst_enabled from kashcare.tenants where id = $1", [w.tenants.A])).gst_enabled).toBe(false);
    const settings = (gstin: string | null, state: string | null, sac: string | null, on: boolean, user = w.users.ownerA) =>
      errorOf(call(user, "select kashcare.update_billing_settings($1, 'Fictional Clinic A LLP', '1 Fictional Road', $2, $3, $4, $5, 7, 200000)", [
        w.tenants.A, gstin, state, sac, on]));
    expect(await settings(null, "29", null, true)).toBe("gst_details_required");
    expect(await settings("29ABCDE1234F1Z5", "27", "999312", true)).toBe("gstin_state_mismatch");
    expect(await settings("NOT-A-GSTIN", "29", "999312", true)).toBe("gstin_invalid");
    expect(await settings("29ABCDE1234F1Z5", "99", "999312", true)).toBe("state_code_invalid");
    expect(await settings("29ABCDE1234F1Z5", "29", "999312", true, w.users.desk)).toBe("forbidden");
    expect(await settings("29ABCDE1234F1Z5", "29", "999312", true, w.users.clin1)).toBe("forbidden");
    // Nor can anyone change the details directly.
    expect(await errorOf(call(w.users.ownerA, "update kashcare.tenants set gstin = null where id = $1", [w.tenants.A]))).toMatch(/permission denied/);
  });

  it("adds 18% as CGST + SGST within the state, IGST across states, rounded to the paisa", async () => {
    const { client } = await clientWithSessions([]);
    const id = await createInvoice(client, [{ description: "Fictional session", amountPaise: 150055 }]);
    expect((await invoice(id)).total_paise).toBe(150055);
    await setGst(true);
    try {
      // Drafts follow the new setting straight away.
      let row = await invoice(id);
      expect(row).toMatchObject({ gst_rate_bp: 1800, cgst_paise: 13505, sgst_paise: 13505, igst_paise: 0, total_paise: 177065, place_of_supply: "29", sac_code: "999312" });
      await call(w.users.desk, "select kashcare.update_invoice_draft($1, $2::jsonb, null, null, '27')", [id, lines({ description: "Fictional session", amountPaise: 150055 })]);
      row = await invoice(id);
      expect(row).toMatchObject({ cgst_paise: 0, sgst_paise: 0, igst_paise: 27010, total_paise: 177065 });
      await issue(id);
      expect(await invoice(id)).toMatchObject({ seller_gstin: "29ABCDE1234F1Z5", seller_state_code: "29", seller_address: "1 Fictional Road, Bengaluru" });
    } finally {
      await setGst(false);
    }
    // An issued invoice keeps its GST after the practice turns it off.
    expect((await invoice(id)).igst_paise).toBe(27010);
  });
});

describe("payments", () => {
  it("are recorded by billing roles against issued invoices, up to what is owed, and set the status", async () => {
    const { client } = await clientWithSessions([]);
    const id = await createInvoice(client, [{ description: "Fictional", amountPaise: 300000 }]);
    expect(await errorOf(pay(id, 1000))).toBe("invoice_not_payable");
    await issue(id);
    expect(await errorOf(pay(id, 1000, w.users.clin1))).toBe("invoice_not_found");
    expect(await errorOf(pay(id, 0))).toBe("payment_amount_invalid");
    expect(await errorOf(pay(id, 300001))).toBe("payment_exceeds_balance");
    expect(await errorOf(call(w.users.desk, "select kashcare.record_payment($1, 100, 'cash', kashcare_private.ist_today() + 1)", [id]))).toBe("payment_date_invalid");
    await pay(id, 100000);
    expect((await invoice(id)).status).toBe("partially_paid");
    await pay(id, 200000);
    expect((await invoice(id)).status).toBe("paid");
    expect(await errorOf(pay(id, 1))).toBe("invoice_not_payable");
  });

  it("recorded in error are reversed with a reason, kept, and no longer count", async () => {
    const { client } = await clientWithSessions([]);
    const id = await createInvoice(client, [{ description: "Fictional", amountPaise: 300000 }]);
    await issue(id);
    const payment = await pay(id, 300000);
    expect(await errorOf(call(w.users.desk, "select kashcare.reverse_payment($1, '')", [payment]))).toBe("reason_required");
    expect(await errorOf(call(w.users.clin1, "select kashcare.reverse_payment($1, 'Fictional mistake')", [payment]))).toBe("payment_not_found");
    await call(w.users.desk, "select kashcare.reverse_payment($1, 'Recorded against the wrong invoice')", [payment]);
    expect((await invoice(id)).status).toBe("issued");
    const kept = await one<Record<string, unknown>>(w.users.ownerA, "select * from kashcare.payments where id = $1", [payment]);
    expect(kept).toMatchObject({ amount_paise: 300000, reverse_reason: "Recorded against the wrong invoice" });
    expect(await errorOf(call(w.users.desk, "select kashcare.reverse_payment($1, 'Again')", [payment]))).toBe("payment_not_reversible");
    expect(await errorOf(w.db.query("update kashcare.payments set amount_paise = 1 where id = $1", [payment]))).toBe("payment_locked");
  });
});

describe("voiding and reissuing", () => {
  it("voids an issued invoice with a reason once no payment stands, keeps its number, and frees its sessions", async () => {
    const { client, sessions } = await clientWithSessions([{ daysAgo: 3 }]);
    const id = await createInvoice(client, [{ sessionId: sessions[0] }]);
    const number = await issue(id);
    const payment = await pay(id, 1000);
    expect(await errorOf(call(w.users.desk, "select kashcare.void_invoice($1, 'Wrong client')", [id]))).toBe("invoice_has_payments");
    await call(w.users.desk, "select kashcare.reverse_payment($1, 'Fictional mistake')", [payment]);
    expect(await errorOf(call(w.users.desk, "select kashcare.void_invoice($1, '')", [id]))).toBe("reason_required");
    await call(w.users.desk, "select kashcare.void_invoice($1, 'Fee entered wrongly')", [id]);
    expect(await invoice(id)).toMatchObject({ status: "void", number, void_reason: "Fee entered wrongly" });
    expect(await rowsAs(w.db, w.users.desk, "select session_id from kashcare.unbilled_sessions($1, $2)", [w.tenants.A, client])).toEqual([{ session_id: sessions[0] }]);
    expect(await errorOf(pay(id, 1))).toBe("invoice_not_payable");
  });

  it("reissues a void invoice once, as a new draft with the same lines", async () => {
    const { client, sessions } = await clientWithSessions([{ daysAgo: 3 }]);
    const id = await createInvoice(client, [{ sessionId: sessions[0], amountPaise: 123400 }, { description: "Fictional extra", amountPaise: 1000 }]);
    expect(await errorOf(call(w.users.desk, "select kashcare.reissue_invoice($1)", [id]))).toBe("invoice_not_void");
    await issue(id);
    await call(w.users.desk, "select kashcare.void_invoice($1, 'Fictional correction')", [id]);
    const fresh = (await one<{ id: string }>(w.users.desk, "select kashcare.reissue_invoice($1) as id", [id])).id;
    expect(await invoice(fresh)).toMatchObject({ status: "draft", replaces_invoice_id: id, subtotal_paise: 124400 });
    expect(await errorOf(call(w.users.desk, "select kashcare.reissue_invoice($1)", [id]))).toBe("invoice_already_reissued");
  });
});

describe("reading", () => {
  it("lists invoices with what is paid; clinicians see only their own clients'", async () => {
    const { client } = await clientWithSessions([]);
    const id = await createInvoice(client, [{ description: "Fictional", amountPaise: 50000 }]);
    await issue(id);
    await pay(id, 20000);
    const listed = await rowsAs<{ id: string; paid_paise: number; client_name: string; overdue: boolean }>(w.db, w.users.desk,
      "select * from kashcare.list_invoices($1, 'open', $2)", [w.tenants.A, client]);
    expect(listed).toEqual([expect.objectContaining({ id, paid_paise: 20000, client_name: "Fictional Payer", overdue: false })]);
    expect(await rowsAs(w.db, w.users.clin1, "select id from kashcare.list_invoices($1, null, $2)", [w.tenants.A, client])).toEqual([{ id }]);
    expect(await rowsAs(w.db, w.users.clin2, "select id from kashcare.list_invoices($1, null, $2)", [w.tenants.A, client])).toEqual([]);
    expect(await rowsAs(w.db, w.users.ownerB, "select id from kashcare.list_invoices($1)", [w.tenants.A])).toEqual([]);
    expect((await one<{ d: unknown }>(w.users.clin2, "select kashcare.invoice_detail($1) as d", [id])).d).toBeNull();
    const detail = (await one<{ d: { payments: { amountPaise: number; reference: string }[] } }>(w.users.clin1, "select kashcare.invoice_detail($1) as d", [id])).d;
    expect(detail.payments).toEqual([expect.objectContaining({ amountPaise: 20000, reference: "FICTIONAL-UTR" })]);
  });

  it("leaves discarded drafts out of the list", async () => {
    const { client } = await clientWithSessions([]);
    const id = await createInvoice(client, [{ description: "Fictional", amountPaise: 100 }]);
    await call(w.users.desk, "select kashcare.discard_invoice_draft($1)", [id]);
    expect(await rowsAs(w.db, w.users.desk, "select id from kashcare.list_invoices($1, null, $2)", [w.tenants.A, client])).toEqual([]);
  });

  it("audits every change", async () => {
    const { client } = await clientWithSessions([]);
    const id = await createInvoice(client, [{ description: "Fictional", amountPaise: 100 }]);
    await issue(id);
    await call(w.users.desk, "select kashcare.void_invoice($1, 'Fictional audit check')", [id]);
    const events = await rowsAs<{ action: string; reason: string | null }>(w.db, w.users.ownerA,
      "select action, reason from kashcare.audit_events where entity_type = 'invoices' and entity_id = $1 order by id", [id]);
    expect(events.length).toBeGreaterThanOrEqual(3);
    expect(events.at(-1)?.reason).toBe("Fictional audit check");
  });
});
