/**
 * Billing, part 2, through the API on the real migrations: payment links,
 * the mock gateway and its signed callbacks, refunds and reports.
 */
import { buildWorld, type World } from "@kashcare/db/fixtures";
import { asUser } from "@kashcare/db/testing";
import type { NestExpressApplication } from "@nestjs/platform-express";
import {
  apiErrorSchema,
  checkoutSchema,
  collectionsReportSchema,
  createdIdSchema,
  gstSummaryReportSchema,
  invoiceDetailSchema,
  outstandingReportSchema,
  payInvoiceSchema,
  paymentLinkCreatedSchema,
  refundCreatedSchema,
} from "@kashcare/shared";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { SIGNATURE_HEADER, signPayload, verifySignature } from "../src/payments/gateway.js";
import { signingKeys, startApi, testConfig, userClaims, type TestUser } from "./support.js";

let world: World;
let app: NestExpressApplication;
let server: ReturnType<NestExpressApplication["getHttpServer"]>;
let keys: Awaited<ReturnType<typeof signingKeys>>;

const auth = async (user: TestUser) => `Bearer ${await keys.sign(userClaims(user))}`;
const get = async (path: string, user: TestUser) => request(server).get(path).set("Authorization", await auth(user));
const post = async (path: string, user: TestUser, body: object = {}) => request(server).post(path).set("Authorization", await auth(user)).send(body);
const anon = (path: string, body: object) => request(server).post(path).send(body);

const base = () => `/v1/practices/${world.tenants.A}`;
const codeOf = (body: unknown) => apiErrorSchema.parse(body).error.code;
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const SECRET = testConfig.gatewaySecret as string;

/** An issued invoice of `amount` paise for a new fictional client. */
async function issued(amount = 150000) {
  const client = randomUUID();
  await asUser(world.db, world.users.desk, (tx) =>
    tx.query("insert into kashcare.clients (id, tenant_id, first_name, last_name) values ($1, $2, 'Secretname', 'Fictional')", [client, world.tenants.A])
  );
  const created = await post(`${base()}/invoices`, world.users.desk, { clientId: client, lines: [{ description: "Fictional session", amountPaise: amount }] });
  const id = createdIdSchema.parse(created.body).id;
  expect((await post(`${base()}/invoices/${id}/issue`, world.users.desk)).status).toBe(200);
  return id;
}
const detail = async (id: string) => invoiceDetailSchema.parse((await get(`${base()}/invoices/${id}`, world.users.desk)).body);
const makeLink = async (id: string) => {
  const res = await post(`${base()}/invoices/${id}/payment-link`, world.users.desk);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return paymentLinkCreatedSchema.parse(res.body);
};

/** Pays an invoice in full through its link and the mock gateway. */
async function payOnline(id: string, outcome: "success" | "failure" = "success") {
  const link = await makeLink(id);
  const started = await anon("/v1/public/payment-links/checkout", { token: link.token, method: "upi" });
  expect(started.status, JSON.stringify(started.body)).toBe(200);
  const order = checkoutSchema.parse(started.body);
  const paid = await anon("/v1/public/mock-gateway/pay", { orderId: order.orderId, outcome });
  expect(paid.status).toBe(200);
  return { link, order, result: paid.body as { status: string } };
}

beforeAll(async () => {
  world = await buildWorld();
  keys = await signingKeys();
  ({ app, server } = await startApi(world.db, keys.verifier));
});
afterAll(async () => {
  await app.close();
  await world.db.close();
});

describe("payment links", () => {
  it("are made by billing roles; the client opens one without an account and sees no client name", async () => {
    const id = await issued(150000);
    expect((await post(`${base()}/invoices/${id}/payment-link`, world.users.clin1)).status).toBe(403);
    expect((await post(`/v1/practices/${world.tenants.A}/invoices/${id}/payment-link`, world.users.ownerB)).status).toBe(404);
    const link = await makeLink(id);
    expect(link.token).toMatch(/^[0-9a-f]{64}$/);
    expect((await detail(id)).paymentLink).toEqual({ id: link.id, createdAt: expect.any(String), expiresAt: link.expiresAt });

    const opened = await anon("/v1/public/payment-links/open", { token: link.token });
    expect(opened.status).toBe(200);
    const shown = payInvoiceSchema.parse(opened.body);
    expect(shown).toMatchObject({ totalPaise: 150000, balancePaise: 150000, onlinePayments: true, number: expect.stringMatching(/^INV\//) });
    expect(JSON.stringify(opened.body)).not.toContain("Secretname");
  });

  it("answer every unusable link the same way and are cancelled by billing roles", async () => {
    const id = await issued();
    const link = await makeLink(id);
    const cancel = await post(`${base()}/invoices/${id}/payment-link/${link.id}/cancel`, world.users.desk);
    expect(cancel.status).toBe(204);
    for (const token of [link.token, "a".repeat(64)]) {
      const res = await anon("/v1/public/payment-links/open", { token });
      expect(res.status).toBe(404);
      expect(codeOf(res.body)).toBe("link_unavailable");
      expect(res.body.error.message).toMatch(/Ask the practice/);
    }
    expect((await anon("/v1/public/payment-links/open", { token: "short" })).status).toBe(400);
  });
});

describe("paying online", () => {
  it("counts a payment only once the gateway's signed callback says it was captured", async () => {
    const id = await issued(120000);
    const link = await makeLink(id);
    const order = checkoutSchema.parse((await anon("/v1/public/payment-links/checkout", { token: link.token, method: "card" })).body);
    expect(order).toMatchObject({ amountPaise: 120000, gateway: "mock" });
    expect((await detail(id)).status).toBe("issued");

    const paid = await anon("/v1/public/mock-gateway/pay", { orderId: order.orderId, outcome: "success" });
    expect(paid.body).toEqual({ status: "captured" });
    const after = await detail(id);
    expect(after).toMatchObject({ status: "paid", paidPaise: 120000 });
    expect(after.payments[0]).toMatchObject({ online: true, method: "card", reference: expect.stringMatching(/^pay_/), recordedByName: null });

    // The order is used up; the link now shows nothing owed and won't start another checkout.
    expect(codeOf((await anon("/v1/public/mock-gateway/pay", { orderId: order.orderId, outcome: "success" })).body)).toBe("order_not_found");
    expect(payInvoiceSchema.parse((await anon("/v1/public/payment-links/open", { token: link.token })).body).balancePaise).toBe(0);
    expect(codeOf((await anon("/v1/public/payment-links/checkout", { token: link.token, method: "upi" })).body)).toBe("invoice_already_paid");
  });

  it("records nothing when the payer's payment fails", async () => {
    const id = await issued();
    const { result } = await payOnline(id, "failure");
    expect(result).toEqual({ status: "failed" });
    expect(await detail(id)).toMatchObject({ status: "issued", paidPaise: 0, payments: [] });
  });

  it("accepts callbacks only with a valid, recent signature over the exact body", async () => {
    const id = await issued(5000);
    const link = await makeLink(id);
    const order = checkoutSchema.parse((await anon("/v1/public/payment-links/checkout", { token: link.token, method: "upi" })).body);
    const event = JSON.stringify({ id: "evt_0123456789ab", type: "payment.captured", orderId: order.orderId, paymentId: "pay_0123456789ab", amountPaise: 5000 });
    const send = (body: string, signature?: string) => {
      const req = request(server).post("/v1/webhooks/mock-gateway").set("Content-Type", "application/json");
      return (signature ? req.set(SIGNATURE_HEADER, signature) : req).send(body);
    };

    expect((await send(event)).status).toBe(401);
    expect((await send(event, signPayload("a-different-fictional-secret-0123456789", event))).status).toBe(401);
    expect((await send(event, signPayload(SECRET, event, Math.floor(Date.now() / 1000) - 3600))).status).toBe(401);
    // The signature covers the exact bytes: the same JSON with different spacing fails.
    expect((await send(event.replace(/,/g, ", "), signPayload(SECRET, event))).status).toBe(401);
    expect((await detail(id)).status).toBe("issued");

    expect((await send(event, signPayload(SECRET, event))).status).toBe(204);
    expect((await detail(id)).status).toBe("paid");
    // Delivered twice: still one payment.
    expect((await send(event, signPayload(SECRET, event))).status).toBe(204);
    expect((await detail(id)).payments).toHaveLength(1);

    const garbage = '{"id":"evt_0123456789ab","type":"payment.stolen"}';
    expect((await send(garbage, signPayload(SECRET, garbage))).status).toBe(400);
  });

  it("refuses a captured amount that doesn't match the order", async () => {
    const id = await issued(5000);
    const link = await makeLink(id);
    const order = checkoutSchema.parse((await anon("/v1/public/payment-links/checkout", { token: link.token, method: "upi" })).body);
    const event = JSON.stringify({ id: "evt_00000000aaaa", type: "payment.captured", orderId: order.orderId, paymentId: "pay_00000000aaaa", amountPaise: 1 });
    const res = await request(server).post("/v1/webhooks/mock-gateway").set("Content-Type", "application/json").set(SIGNATURE_HEADER, signPayload(SECRET, event)).send(event);
    expect(res.status).toBe(422);
    expect((await detail(id)).status).toBe("issued");
  });
});

describe("refunds", () => {
  it("of an online payment go through the gateway and reopen the balance", async () => {
    const id = await issued(100000);
    await payOnline(id);
    const payment = (await detail(id)).payments[0];
    const url = `${base()}/invoices/${id}/payments/${payment.id}/refunds`;
    expect((await post(url, world.users.clin1, { amountPaise: 100, reason: "Fictional" })).status).toBe(403);
    const res = await post(url, world.users.desk, { amountPaise: 40000, reason: "Fictional partial refund" });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(refundCreatedSchema.parse(res.body).status).toBe("succeeded");
    const after = await detail(id);
    expect(after).toMatchObject({ status: "partially_paid", paidPaise: 60000 });
    expect(after.payments[0].refunds).toEqual([
      expect.objectContaining({ amountPaise: 40000, status: "succeeded", method: "upi", reason: "Fictional partial refund" }),
    ]);
    expect(codeOf((await post(url, world.users.desk, { amountPaise: 60001, reason: "Too much" })).body)).toBe("refund_exceeds_payment");
  });

  it("of a hand-recorded payment need the way the money went back, and then the invoice can be voided", async () => {
    const id = await issued(30000);
    const pay = await post(`${base()}/invoices/${id}/payments`, world.users.desk, { amountPaise: 30000, method: "cash", receivedOn: today() });
    const paymentId = createdIdSchema.parse(pay.body).id;
    const url = `${base()}/invoices/${id}/payments/${paymentId}/refunds`;
    expect(codeOf((await post(url, world.users.desk, { amountPaise: 30000, reason: "Charged in error" })).body)).toBe("payment_method_required");
    expect(codeOf((await post(`${base()}/invoices/${id}/void`, world.users.desk, { reason: "Charged in error" })).body)).toBe("invoice_has_payments");
    const res = await post(url, world.users.desk, { amountPaise: 30000, reason: "Charged in error", method: "cash" });
    expect(refundCreatedSchema.parse(res.body).status).toBe("succeeded");
    expect((await post(`${base()}/invoices/${id}/void`, world.users.desk, { reason: "Charged in error" })).status).toBe(204);
  });
});

describe("reports", () => {
  it("are for billing roles: collections, outstanding by age, and GST by month", async () => {
    const id = await issued(25000);
    await post(`${base()}/invoices/${id}/payments`, world.users.desk, { amountPaise: 10000, method: "upi", receivedOn: today() });

    const collections = await get(`${base()}/billing-reports/collections?from=${today()}&to=${today()}`, world.users.desk);
    expect(collections.status).toBe(200);
    const c = collectionsReportSchema.parse(collections.body);
    expect(c.rows.find((r) => r.method === "upi")?.receivedPaise).toBeGreaterThanOrEqual(10000);

    const outstanding = outstandingReportSchema.parse((await get(`${base()}/billing-reports/outstanding`, world.users.ownerA)).body);
    expect(outstanding.invoices.find((i) => i.invoiceId === id)).toMatchObject({ balancePaise: 15000, bucket: "current", daysPastDue: -7 });
    expect(outstanding.asOf).toBe(today());

    const gst = gstSummaryReportSchema.parse((await get(`${base()}/billing-reports/gst-summary?from=${today().slice(0, 8)}01&to=${today()}`, world.users.adminA)).body);
    expect(gst.months).toEqual([expect.objectContaining({ month: today().slice(0, 7), invoices: expect.any(Number) })]);

    for (const path of ["collections?from=2026-12-01&to=2026-12-31", "outstanding", "gst-summary?from=2026-04-01&to=2027-03-31"]) {
      expect((await get(`${base()}/billing-reports/${path}`, world.users.clin1)).status).toBe(403);
      expect((await get(`${base()}/billing-reports/${path}`, world.users.ownerB)).status).toBe(404);
    }
    expect((await get(`${base()}/billing-reports/collections?from=2026-12-31&to=2026-12-01`, world.users.desk)).status).toBe(400);
    expect(codeOf((await get(`${base()}/billing-reports/collections?from=2024-01-01&to=2026-12-01`, world.users.desk)).body)).toBe("report_range_invalid");
  });
});

describe("signatures", () => {
  it("check the key, the body and the time", () => {
    const body = '{"a":1}';
    const now = 1_800_000_000;
    const header = signPayload("k".repeat(32), body, now);
    expect(verifySignature("k".repeat(32), body, header, now)).toBe(true);
    expect(verifySignature("k".repeat(32), body, header, now + 301)).toBe(false);
    expect(verifySignature("j".repeat(32), body, header, now)).toBe(false);
    expect(verifySignature("k".repeat(32), '{"a":2}', header, now)).toBe(false);
    expect(verifySignature("k".repeat(32), body, undefined, now)).toBe(false);
    expect(verifySignature("k".repeat(32), body, header.replace("v1=", "v1=0"), now)).toBe(false);
  });
});

describe("with online payments off", () => {
  it("makes no links, takes no checkouts and has no gateway routes", async () => {
    const off = await startApi(world.db, keys.verifier, { config: { paymentGateway: "off", gatewaySecret: null } });
    try {
      const id = await issued();
      const link = await makeLink(id); // made while on, by the main app
      const s = off.server;
      const res = await request(s).post(`${base()}/invoices/${id}/payment-link`).set("Authorization", await auth(world.users.desk)).send({});
      expect(res.status).toBe(503);
      expect(codeOf(res.body)).toBe("online_payments_off");
      const opened = await request(s).post("/v1/public/payment-links/open").send({ token: link.token });
      expect(payInvoiceSchema.parse(opened.body).onlinePayments).toBe(false);
      expect((await request(s).post("/v1/public/payment-links/checkout").send({ token: link.token, method: "upi" })).status).toBe(503);
      expect((await request(s).post("/v1/public/mock-gateway/pay").send({ orderId: `order_${"0".repeat(24)}`, outcome: "success" })).status).toBe(404);
      expect((await request(s).post("/v1/webhooks/mock-gateway").send({})).status).toBe(404);
    } finally {
      await off.app.close();
    }
  });
});
