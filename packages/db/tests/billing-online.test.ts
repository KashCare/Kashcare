/**
 * Billing, part 2: payment links clients pay through the (mock) gateway,
 * refunds, and billing reports.
 *
 * Only a hash of a link's secret is stored; a link shows no client name and
 * every refusal looks the same; a checkout counts only once the gateway role
 * confirms it, and nobody else can confirm one; refunds can't exceed what was
 * paid and reopen the balance; reports are for billing roles only.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { asAnon, asUser, errorOf, rowsAs, type TestUser } from "./harness";
import { buildWorld, type World } from "./fixtures";

let w: World;

beforeAll(async () => {
  w = await buildWorld();
});

const call = (user: TestUser, sql: string, params: unknown[] = []) => asUser(w.db, user, (tx) => tx.query(sql, params));
const one = async <T = Record<string, unknown>>(user: TestUser, sql: string, params: unknown[] = []) =>
  (await rowsAs<T>(w.db, user, sql, params))[0];
const sha256 = (value: string) => createHash("sha256").update(value).digest();

/** Run as the role the API switches to after checking a gateway signature. */
function asGateway<T>(db: PGlite, sql: string, params: unknown[] = []) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "kashcare_payment_gateway" })]);
    await tx.exec("set local role kashcare_payment_gateway");
    return (await tx.query<T>(sql, params)).rows;
  });
}

/** An issued invoice for a new fictional client: one line of `amount` paise. */
async function issuedInvoice(amount = 150000, firstName = "Fictional") {
  const client = randomUUID();
  await call(w.users.desk, "insert into kashcare.clients (id, tenant_id, first_name, last_name, primary_clinician_id) values ($1, $2, $3, 'Hiddensurname', $4)", [
    client, w.tenants.A, firstName, w.users.clin1.id,
  ]);
  const { id } = await one<{ id: string }>(w.users.desk, "select kashcare.create_invoice($1, $2, $3::jsonb) as id", [
    w.tenants.A, client, JSON.stringify([{ description: "Individual session, fictional", amountPaise: amount }]),
  ]);
  await call(w.users.desk, "select kashcare.issue_invoice($1)", [id]);
  return { client, invoice: id };
}

type Link = { id: string; token: string; expires_at: Date };
const createLink = (invoice: string, user = w.users.desk) =>
  rowsAs<Link>(w.db, user, "select * from kashcare.create_payment_link($1)", [invoice]).then((rows) => rows[0]);
const open = (token: string) =>
  asAnon(w.db, async (tx) => (await tx.query<{ d: Record<string, unknown> }>("select kashcare_pay.open($1) as d", [token])).rows[0].d);
const checkout = (token: string, method = "upi") =>
  asAnon(w.db, async (tx) => (await tx.query<{ order_id: string; amount_paise: number }>("select * from kashcare_pay.start_checkout($1, $2)", [token, method])).rows[0]);
const captured = (order: string, amount: number, paymentId = `pay_${randomUUID().slice(0, 12)}`) =>
  asGateway<{ ok: boolean }>(w.db, "select kashcare_gateway.payment_captured($1, $2, $3) as ok", [order, paymentId, amount]).then((r) => r[0].ok);
const detail = (invoice: string, user = w.users.desk) =>
  one<{ d: { status: string; payments: { id: string; online: boolean; amountPaise: number; reference: string | null; refunds: { status: string; amountPaise: number }[] }[]; paymentLink: { id: string } | null } }>(
    user, "select kashcare.invoice_detail($1) as d", [invoice]).then((r) => r.d);
const status = (invoice: string) => detail(invoice).then((d) => d.status);
const payByHand = (invoice: string, amount: number) =>
  one<{ id: string }>(w.users.desk, "select kashcare.record_payment($1, $2, 'cash', kashcare_private.ist_today()) as id", [invoice, amount]).then((r) => r.id);
type Refund = { id: string; status: string; provider: string; provider_ref: string | null; provider_payment_id: string | null };
const refund = (payment: string, amount: number, reason = "Fictional refund reason", method: string | null = "cash", user = w.users.desk) =>
  rowsAs<Refund>(w.db, user, "select * from kashcare.refund_payment($1, $2, $3, $4::kashcare.payment_method)", [payment, amount, reason, method]).then((r) => r[0]);

/** An invoice paid online in full: link, checkout, captured. */
async function paidOnline(amount = 150000) {
  const { invoice } = await issuedInvoice(amount);
  const link = await createLink(invoice);
  const order = await checkout(link.token);
  await captured(order.order_id, order.amount_paise);
  const payment = (await detail(invoice)).payments[0];
  return { invoice, link, order, payment };
}

describe("payment links", () => {
  it("are made by billing roles for issued invoices with something owing; the secret is shown once, only its hash kept", async () => {
    const { invoice } = await issuedInvoice();
    for (const user of [w.users.clin1, w.users.ownerB, w.users.coord]) {
      expect(await errorOf(createLink(invoice, user))).toBe("invoice_not_found");
    }
    const link = await createLink(invoice);
    expect(link.token).toMatch(/^[0-9a-f]{64}$/);
    const days = (new Date(link.expires_at).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.99);
    expect(days).toBeLessThanOrEqual(7);
    const { rows } = await w.db.query<{ row: string; token_hash: Uint8Array }>("select to_jsonb(l)::text as row, token_hash from kashcare.payment_links l where id = $1", [link.id]);
    expect(rows[0].row).not.toContain(link.token);
    expect(Buffer.from(rows[0].token_hash).equals(sha256(link.token))).toBe(true);

    expect((await detail(invoice)).paymentLink?.id).toBe(link.id);
    expect((await detail(invoice, w.users.clin1)).paymentLink).toBeNull();
    // Nobody reads the hash, not even billing roles.
    expect(await errorOf(call(w.users.ownerA, "select token_hash from kashcare.payment_links"))).toMatch(/permission denied/);
    expect(await errorOf(call(w.users.ownerA, "update kashcare.payment_links set expires_at = now() + interval '20 days'"))).toMatch(/permission denied/);
  });

  it("aren't made for drafts, void or paid invoices", async () => {
    const client = randomUUID();
    await call(w.users.desk, "insert into kashcare.clients (id, tenant_id, first_name, last_name) values ($1, $2, 'Draft', 'Fictional')", [client, w.tenants.A]);
    const draft = (await one<{ id: string }>(w.users.desk, "select kashcare.create_invoice($1, $2, $3::jsonb) as id", [
      w.tenants.A, client, JSON.stringify([{ description: "Fictional", amountPaise: 100 }]),
    ])).id;
    expect(await errorOf(createLink(draft))).toBe("invoice_not_payable");
    const { invoice } = await issuedInvoice(5000);
    await payByHand(invoice, 5000);
    expect(await errorOf(createLink(invoice))).toBe("invoice_not_payable");
  });

  it("open as the invoice, with no client name, and say how much is owed", async () => {
    const { invoice } = await issuedInvoice(150000, "Secretfirstname");
    await payByHand(invoice, 50000);
    const link = await createLink(invoice);
    const shown = await open(link.token);
    expect(shown).toMatchObject({
      practiceName: expect.any(String),
      number: expect.stringMatching(/^INV\//),
      totalPaise: 150000,
      paidPaise: 50000,
      balancePaise: 100000,
      lines: [{ description: "Individual session, fictional", amountPaise: 150000, waived: false }],
    });
    expect(JSON.stringify(shown)).not.toMatch(/Secretfirstname|Hiddensurname/);
    expect(Object.keys(shown)).not.toContain("billToName");
  });

  it("give the same answer for every link that can't be used", async () => {
    const { invoice } = await issuedInvoice();
    const old = await createLink(invoice);
    const current = await createLink(invoice); // making a new one cancels the old
    const cancelled = await issuedInvoice();
    const cancelledLink = await createLink(cancelled.invoice);
    await call(w.users.desk, "select kashcare.revoke_payment_link($1)", [cancelledLink.id]);
    const expired = await issuedInvoice();
    const expiredLink = await createLink(expired.invoice);
    await w.db.query("alter table kashcare.payment_links disable trigger guard_payment_link");
    await w.db.query("update kashcare.payment_links set created_at = now() - interval '8 days', expires_at = now() - interval '1 day' where id = $1", [expiredLink.id]);
    await w.db.query("alter table kashcare.payment_links enable trigger guard_payment_link");
    const voided = await issuedInvoice();
    const voidedLink = await createLink(voided.invoice);
    await call(w.users.desk, "select kashcare.void_invoice($1, 'Fictional mistake')", [voided.invoice]);

    for (const token of [old.token, cancelledLink.token, expiredLink.token, voidedLink.token, "f".repeat(64), "not-a-token", ""]) {
      expect(await errorOf(open(token))).toBe("link_unavailable");
      expect(await errorOf(checkout(token))).toBe("link_unavailable");
    }
    expect(await open(current.token)).toMatchObject({ balancePaise: 150000 });
  });

  it("can't be called by signed-in users, and anon can call nothing else", async () => {
    const { invoice } = await issuedInvoice();
    const link = await createLink(invoice);
    expect(await errorOf(call(w.users.desk, "select kashcare_pay.open($1)", [link.token]))).toMatch(/permission denied/);
    expect(await errorOf(asAnon(w.db, (tx) => tx.query("select kashcare.create_payment_link($1)", [invoice])))).toMatch(/permission denied/);
    expect(await errorOf(asAnon(w.db, (tx) => tx.query("select kashcare_gateway.payment_failed('order_x')")))).toMatch(/permission denied/);
    expect(await errorOf(asAnon(w.db, (tx) => tx.query("select * from kashcare.payment_links")))).toMatch(/permission denied/);
  });
});

describe("paying online", () => {
  it("records a pending payment for what is owed, which doesn't count until the gateway confirms it", async () => {
    const { invoice } = await issuedInvoice(150000);
    await payByHand(invoice, 40000);
    const link = await createLink(invoice);
    const order = await checkout(link.token, "card");
    expect(order.order_id).toMatch(/^order_[0-9a-f]{24}$/);
    expect(order.amount_paise).toBe(110000);
    expect(await status(invoice)).toBe("partially_paid");
    expect((await detail(invoice)).payments).toHaveLength(1); // pending attempts aren't listed
    expect(await errorOf(checkout(link.token, "cash"))).toBe("payment_method_invalid");

    expect(await captured(order.order_id, 110000, "pay_fictional01")).toBe(true);
    const after = await detail(invoice);
    expect(after.status).toBe("paid");
    expect(after.payments.map((p) => [p.amountPaise, p.online, p.reference])).toEqual([
      [40000, false, null],
      [110000, true, "pay_fictional01"],
    ]);
    // The same callback again changes nothing.
    expect(await captured(order.order_id, 110000, "pay_fictional01")).toBe(false);
    expect(await errorOf(checkout(link.token))).toBe("invoice_already_paid");
    expect(await open(link.token)).toMatchObject({ balancePaise: 0, paidPaise: 150000 });
  });

  it("can't be confirmed by the browser's roles, only the gateway role", async () => {
    const { invoice } = await issuedInvoice();
    const link = await createLink(invoice);
    const order = await checkout(link.token);
    for (const run of [
      () => asAnon(w.db, (tx) => tx.query("select kashcare_gateway.payment_captured($1, 'pay_x1', $2)", [order.order_id, order.amount_paise])),
      () => call(w.users.ownerA, "select kashcare_gateway.payment_captured($1, 'pay_x1', $2)", [order.order_id, order.amount_paise]),
      () => call(w.users.ownerA, "update kashcare.payments set status = 'succeeded', received_at = now() where provider_ref = $1", [order.order_id]),
    ]) {
      expect(await errorOf(run())).toMatch(/permission denied/);
    }
    expect(await status(invoice)).toBe("issued");
  });

  it("gives the gateway role nothing but the callbacks", async () => {
    expect(await errorOf(asGateway(w.db, "select * from kashcare.invoices"))).toMatch(/permission denied/);
    expect(await errorOf(asGateway(w.db, "select kashcare.create_payment_link($1)", [randomUUID()]))).toMatch(/permission denied/);
    expect(await errorOf(asGateway(w.db, "select kashcare_pay.open($1)", ["f".repeat(64)]))).toMatch(/permission denied/);
    const { rows } = await w.db.query<Record<string, boolean>>(
      `select pg_has_role('kashcare_api', 'kashcare_payment_gateway', 'MEMBER') as api_member,
              pg_has_role('kashcare_payment_gateway', 'authenticated', 'MEMBER') as authenticated,
              pg_has_role('kashcare_payment_gateway', 'anon', 'MEMBER') as anon,
              (select rolcanlogin or rolbypassrls or rolsuper from pg_roles where rolname = 'kashcare_payment_gateway') as privileged`
    );
    expect(rows[0]).toEqual({ api_member: true, authenticated: false, anon: false, privileged: false });
  });

  it("rejects a callback whose amount doesn't match, and records failures", async () => {
    const { invoice } = await issuedInvoice();
    const link = await createLink(invoice);
    const order = await checkout(link.token);
    expect(await errorOf(captured(order.order_id, order.amount_paise - 1))).toBe("gateway_event_mismatch");
    const ok = await asGateway<{ ok: boolean }>(w.db, "select kashcare_gateway.payment_failed($1) as ok", [order.order_id]);
    expect(ok[0].ok).toBe(true);
    expect(await captured(order.order_id, order.amount_paise)).toBe(false); // a failed order stays failed
    expect(await status(invoice)).toBe("issued");
    expect(await captured("order_unknown", 100)).toBe(false);
  });

  it("still counts money captured after the invoice was paid another way, so it can be refunded", async () => {
    const { invoice } = await issuedInvoice(20000);
    const link = await createLink(invoice);
    const order = await checkout(link.token);
    await payByHand(invoice, 20000);
    expect(await captured(order.order_id, 20000)).toBe(true);
    const list = await one<{ paid_paise: number; total_paise: number }>(w.users.desk, "select * from kashcare.list_invoices($1) where id = $2", [w.tenants.A, invoice]);
    expect(list).toMatchObject({ paid_paise: 40000, total_paise: 20000 });
    const online = (await detail(invoice)).payments.find((p) => p.online)!;
    await refund(online.id, 20000, "Paid twice (fictional)", null);
    expect(await status(invoice)).toBe("paid");
  });

  it("limits checkout attempts per link", async () => {
    const { invoice } = await issuedInvoice();
    const link = await createLink(invoice);
    for (let i = 0; i < 20; i += 1) await checkout(link.token);
    expect(await errorOf(checkout(link.token))).toBe("checkout_limit");
  });
});

describe("refunds", () => {
  it("of a hand-recorded payment are recorded at once, in part or in full, and reopen the balance", async () => {
    const { invoice } = await issuedInvoice(100000);
    const payment = await payByHand(invoice, 100000);
    expect(await status(invoice)).toBe("paid");

    const first = await refund(payment, 30000, "Session fee reduced (fictional)", "upi");
    expect(first).toMatchObject({ status: "succeeded", provider: "manual", provider_ref: null });
    expect(await status(invoice)).toBe("partially_paid");
    expect(await errorOf(refund(payment, 70001))).toBe("refund_exceeds_payment");
    expect(await errorOf(refund(payment, 0))).toBe("refund_amount_invalid");
    expect(await errorOf(refund(payment, 100, "  "))).toBe("reason_required");
    expect(await errorOf(refund(payment, 100, "Fictional reason", null))).toBe("payment_method_required");
    await refund(payment, 70000);
    expect(await status(invoice)).toBe("issued");
    const shown = (await detail(invoice)).payments[0].refunds;
    expect(shown.map((r) => [r.amountPaise, r.status])).toEqual([[30000, "succeeded"], [70000, "succeeded"]]);

    // Fully refunded, so it can be voided now; a refunded payment can't be reversed.
    expect(await errorOf(call(w.users.desk, "select kashcare.reverse_payment($1, 'Fictional error')", [payment]))).toBe("payment_has_refunds");
    await call(w.users.desk, "select kashcare.void_invoice($1, 'Charged in error (fictional)')", [invoice]);
    expect(await status(invoice)).toBe("void");
  });

  it("of an online payment go through the gateway and count only once it confirms", async () => {
    const { invoice, payment } = await paidOnline(150000);
    const pending = await refund(payment.id, 50000, "Fictional partial refund", null);
    expect(pending).toMatchObject({ status: "pending", provider: "mock", provider_payment_id: payment.reference });
    expect(pending.provider_ref).toMatch(/^rfnd_[0-9a-f]{24}$/);
    expect(await status(invoice)).toBe("paid");
    // A pending refund holds its amount, and the invoice can't be voided meanwhile.
    expect(await errorOf(refund(payment.id, 100001, "Fictional", null))).toBe("refund_exceeds_payment");

    const done = await asGateway<{ ok: boolean }>(w.db, "select kashcare_gateway.refund_processed($1) as ok", [pending.provider_ref]);
    expect(done[0].ok).toBe(true);
    expect(await status(invoice)).toBe("partially_paid");
    const again = await asGateway<{ ok: boolean }>(w.db, "select kashcare_gateway.refund_processed($1) as ok", [pending.provider_ref]);
    expect(again[0].ok).toBe(false);

    const second = await refund(payment.id, 100000, "Fictional rest", null);
    await asGateway(w.db, "select kashcare_gateway.refund_failed($1)", [second.provider_ref]);
    expect(await status(invoice)).toBe("partially_paid");
    // A failed refund frees its amount again.
    await refund(payment.id, 100000, "Fictional retry", null);
  });

  it("are for billing roles only, and online payments can't be reversed instead", async () => {
    const { invoice, payment } = await paidOnline(10000);
    for (const user of [w.users.clin1, w.users.ownerB]) {
      expect(await errorOf(refund(payment.id, 100, "Fictional", "cash", user))).toBe("payment_not_found");
    }
    expect(await errorOf(call(w.users.desk, "select kashcare.reverse_payment($1, 'Fictional error')", [payment.id]))).toBe("payment_not_reversible");
    expect(await errorOf(call(w.users.desk, "insert into kashcare.refunds (tenant_id, invoice_id, payment_id, amount_paise, method, provider, status, reason, refunded_at) values ($1, $2, $3, 1, 'cash', 'manual', 'succeeded', 'Fictional', now())", [w.tenants.A, invoice, payment.id]))).toMatch(/permission denied/);
  });

  it("are visible to the client's clinician but not to other practices", async () => {
    const { invoice } = await issuedInvoice(10000);
    const payment = await payByHand(invoice, 10000);
    await refund(payment, 1000);
    expect((await rowsAs(w.db, w.users.clin1, "select * from kashcare.refunds where invoice_id = $1", [invoice])).length).toBe(1);
    expect((await rowsAs(w.db, w.users.clin2, "select * from kashcare.refunds where invoice_id = $1", [invoice])).length).toBe(0);
    expect((await rowsAs(w.db, w.users.ownerB, "select * from kashcare.refunds where invoice_id = $1", [invoice])).length).toBe(0);
  });

  it("are audited with their reason", async () => {
    const { invoice } = await issuedInvoice(10000);
    const payment = await payByHand(invoice, 10000);
    const r = await refund(payment, 2500, "Audited fictional reason");
    const events = await rowsAs<{ action: string; reason: string | null }>(w.db, w.users.ownerA,
      "select action, reason from kashcare.audit_events where entity_type = 'refunds' and entity_id = $1", [r.id]);
    expect(events).toEqual([{ action: "create", reason: "Audited fictional reason" }]);
  });
});

describe("reports", () => {
  it("collections: received and refunded by day and method, only for billing roles", async () => {
    const { rows: before } = await w.db.query<{ received: string; refunded: string }>(
      `select coalesce(sum(received_paise), 0)::text as received, coalesce(sum(refunded_paise), 0)::text as refunded
         from kashcare.billing_collections($1, kashcare_private.ist_today(), kashcare_private.ist_today())`, [w.tenants.A]);
    // The superuser reading above isn't a billing role, so sees nothing.
    expect(before[0]).toEqual({ received: "0", refunded: "0" });

    const sum = async (user: TestUser) => {
      const rows = await rowsAs<{ method: string; received_paise: string; refunded_paise: string }>(w.db, user,
        "select * from kashcare.billing_collections($1, kashcare_private.ist_today() - 1, kashcare_private.ist_today())", [w.tenants.A]);
      return rows;
    };
    const start = await sum(w.users.desk);
    const total = (rows: typeof start, key: "received_paise" | "refunded_paise", method: string) =>
      rows.filter((r) => r.method === method).reduce((n, r) => n + Number(r[key]), 0);

    const { invoice } = await issuedInvoice(30000);
    const payment = await payByHand(invoice, 30000);
    await refund(payment, 5000, "Fictional", "upi");
    const end = await sum(w.users.desk);
    expect(total(end, "received_paise", "cash") - total(start, "received_paise", "cash")).toBe(30000);
    expect(total(end, "refunded_paise", "upi") - total(start, "refunded_paise", "upi")).toBe(5000);

    expect(await sum(w.users.clin1)).toEqual([]);
    expect(await sum(w.users.ownerB)).toEqual([]);
    expect(await errorOf(rowsAs(w.db, w.users.desk, "select * from kashcare.billing_collections($1, '2026-01-02', '2026-01-01')", [w.tenants.A]))).toBe("report_range_invalid");
    expect(await errorOf(rowsAs(w.db, w.users.desk, "select * from kashcare.billing_collections($1, '2024-01-01', '2026-01-01')", [w.tenants.A]))).toBe("report_range_invalid");
  });

  it("outstanding: issued invoices with a balance and how many days past due", async () => {
    const { invoice } = await issuedInvoice(40000);
    await payByHand(invoice, 15000);
    const rows = await rowsAs<{ invoice_id: string; balance_paise: number; days_past_due: number }>(w.db, w.users.desk,
      "select * from kashcare.billing_outstanding($1)", [w.tenants.A]);
    const mine = rows.find((r) => r.invoice_id === invoice)!;
    expect(mine.balance_paise).toBe(25000);
    expect(mine.days_past_due).toBe(-7); // due in 7 days
    expect(rows.every((r) => r.balance_paise > 0)).toBe(true);
    expect(await rowsAs(w.db, w.users.clin1, "select * from kashcare.billing_outstanding($1)", [w.tenants.A])).toEqual([]);
  });

  it("GST summary: issued invoices by month, leaving out void ones", async () => {
    const month = async () => {
      const rows = await rowsAs<{ invoices: number; taxable_paise: string; total_paise: string }>(w.db, w.users.ownerA,
        "select * from kashcare.billing_gst_summary($1, date_trunc('month', kashcare_private.ist_today())::date, kashcare_private.ist_today())", [w.tenants.A]);
      return rows[0] ?? { invoices: 0, taxable_paise: "0", total_paise: "0" };
    };
    const before = await month();
    await issuedInvoice(12345);
    const voided = await issuedInvoice(5000);
    await call(w.users.desk, "select kashcare.void_invoice($1, 'Fictional mistake')", [voided.invoice]);
    const after = await month();
    expect(after.invoices - before.invoices).toBe(1);
    expect(Number(after.taxable_paise) - Number(before.taxable_paise)).toBe(12345);
    expect(await rowsAs(w.db, w.users.clin1, "select * from kashcare.billing_gst_summary($1, '2026-04-01', '2027-03-31')", [w.tenants.A])).toEqual([]);
  });
});
