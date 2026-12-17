/**
 * Billing through the API, on the real migrations: settings, invoices from
 * sessions, issuing, payments recorded by hand, voiding and reissuing.
 */
import { buildWorld, type World } from "@kashcare/db/fixtures";
import { asUser } from "@kashcare/db/testing";
import type { NestExpressApplication } from "@nestjs/platform-express";
import {
  apiErrorSchema,
  billingSettingsSchema,
  createdIdSchema,
  invoiceDetailSchema,
  invoiceListResponseSchema,
  unbilledSessionsResponseSchema,
} from "@kashcare/shared";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { signingKeys, startApi, userClaims, type TestUser } from "./support.js";

let world: World;
let app: NestExpressApplication;
let server: ReturnType<NestExpressApplication["getHttpServer"]>;
let keys: Awaited<ReturnType<typeof signingKeys>>;

const auth = async (user: TestUser) => `Bearer ${await keys.sign(userClaims(user))}`;
const get = async (path: string, user: TestUser) => request(server).get(path).set("Authorization", await auth(user));
const post = async (path: string, user: TestUser, body: object = {}) => request(server).post(path).set("Authorization", await auth(user)).send(body);
const put = async (path: string, user: TestUser, body: object) => request(server).put(path).set("Authorization", await auth(user)).send(body);

const base = () => `/v1/practices/${world.tenants.A}`;
const codeOf = (body: unknown) => apiErrorSchema.parse(body).error.code;
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

const SETTINGS = {
  legalName: "Fictional Clinic A LLP",
  billingAddress: "1 Fictional Road, Bengaluru",
  gstin: null,
  stateCode: "29",
  sacCode: null,
  gstEnabled: false,
  invoiceDueDays: 7,
  defaultFeePaise: 150000,
};

async function clientWithSession(fee: number | null = 200000) {
  const client = randomUUID();
  const session = randomUUID();
  await asUser(world.db, world.users.desk, async (tx) => {
    await tx.query("insert into kashcare.clients (id, tenant_id, first_name, last_name, primary_clinician_id) values ($1, $2, 'Fictional', 'Billed', $3)", [
      client, world.tenants.A, world.users.clin1.id,
    ]);
    await tx.query(
      `insert into kashcare.sessions (id, tenant_id, clinician_id, starts_at, ends_at, status, fee_paise)
       values ($1, $2, $3, now() - interval '3 days', now() - interval '3 days' + interval '50 minutes', 'completed', $4)`,
      [session, world.tenants.A, world.users.clin1.id, fee]);
    await tx.query("insert into kashcare.session_participants (tenant_id, session_id, client_id) values ($1, $2, $3)", [world.tenants.A, session, client]);
  });
  return { client, session };
}

async function draftFor(client: string, lines: object[]) {
  const res = await post(`${base()}/invoices`, world.users.desk, { clientId: client, lines });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return createdIdSchema.parse(res.body).id;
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

describe("billing settings", () => {
  it("are read by billing roles and changed by owners and admins only", async () => {
    const saved = await put(`${base()}/billing-settings`, world.users.ownerA, SETTINGS);
    expect(saved.status).toBe(200);
    expect(billingSettingsSchema.parse(saved.body)).toMatchObject({ legalName: "Fictional Clinic A LLP", gstEnabled: false, defaultFeePaise: 150000 });
    expect((await get(`${base()}/billing-settings`, world.users.desk)).status).toBe(200);
    expect((await get(`${base()}/billing-settings`, world.users.clin1)).status).toBe(403);
    expect((await put(`${base()}/billing-settings`, world.users.desk, SETTINGS)).status).toBe(403);
    expect((await get(`/v1/practices/${world.tenants.A}/billing-settings`, world.users.ownerB)).status).toBe(404);
  });

  it("explains what GST needs", async () => {
    const res = await put(`${base()}/billing-settings`, world.users.ownerA, { ...SETTINGS, gstEnabled: true });
    expect(res.status).toBe(422);
    expect(codeOf(res.body)).toBe("gst_details_required");
    expect(res.body.error.message).toMatch(/GSTIN, state and SAC code/);
    const mismatch = await put(`${base()}/billing-settings`, world.users.ownerA, { ...SETTINGS, gstin: "27ABCDE1234F1Z5", sacCode: "999312", gstEnabled: true });
    expect(codeOf(mismatch.body)).toBe("gstin_state_mismatch");
  });
});

describe("invoices", () => {
  it("lists a client's unbilled sessions and drafts an invoice from them", async () => {
    const { client, session } = await clientWithSession();
    const unbilled = unbilledSessionsResponseSchema.parse((await get(`${base()}/clients/${client}/unbilled-sessions`, world.users.desk)).body);
    expect(unbilled.sessions).toEqual([expect.objectContaining({ sessionId: session, feePaise: 200000, status: "completed" })]);
    expect((await get(`${base()}/clients/${client}/unbilled-sessions`, world.users.clin1)).status).toBe(403);

    const id = await draftFor(client, [{ sessionId: session }, { description: "Fictional worksheet pack", amountPaise: 50000 }]);
    const detail = invoiceDetailSchema.parse((await get(`${base()}/invoices/${id}`, world.users.desk)).body);
    expect(detail).toMatchObject({ status: "draft", number: null, subtotalPaise: 250000, totalPaise: 250000, paidPaise: 0, billToName: "Fictional Billed" });
    expect(detail.lines.map((l) => l.amountPaise)).toEqual([200000, 50000]);
  });

  it("issues, takes payments, and shows the balance in the list", async () => {
    const { client, session } = await clientWithSession();
    const id = await draftFor(client, [{ sessionId: session }]);
    const issued = await post(`${base()}/invoices/${id}/issue`, world.users.desk);
    expect(issued.status).toBe(200);
    expect(issued.body.number).toMatch(/^INV\/\d{2}-\d{2}\/\d{5}$/);

    expect((await post(`${base()}/invoices/${id}/payments`, world.users.desk, { amountPaise: 300000, method: "cash", receivedOn: today() })).body.error.code).toBe("payment_exceeds_balance");
    const paid = await post(`${base()}/invoices/${id}/payments`, world.users.desk, { amountPaise: 50000, method: "upi", receivedOn: today(), reference: "FICTIONAL-UTR-1" });
    expect(paid.status).toBe(201);

    const list = invoiceListResponseSchema.parse((await get(`${base()}/invoices?status=open&clientId=${client}`, world.users.desk)).body);
    expect(list.invoices).toEqual([expect.objectContaining({ id, status: "partially_paid", totalPaise: 200000, paidPaise: 50000, issuedOn: today() })]);
    const detail = invoiceDetailSchema.parse((await get(`${base()}/invoices/${id}`, world.users.desk)).body);
    expect(detail.paidPaise).toBe(50000);
    expect(detail.payments).toEqual([expect.objectContaining({ amountPaise: 50000, method: "upi", reference: "FICTIONAL-UTR-1", reversedAt: null })]);
  });

  it("keeps issued invoices unchanged; mistakes are reversed and voided with a reason, then reissued", async () => {
    const { client, session } = await clientWithSession();
    const id = await draftFor(client, [{ sessionId: session }]);
    await post(`${base()}/invoices/${id}/issue`, world.users.desk);
    const edit = await put(`${base()}/invoices/${id}`, world.users.desk, { lines: [{ description: "Changed", amountPaise: 1 }], dueOn: null });
    expect(edit.status).toBe(422);
    expect(codeOf(edit.body)).toBe("invoice_not_draft");

    const payment = createdIdSchema.parse((await post(`${base()}/invoices/${id}/payments`, world.users.desk, { amountPaise: 1000, method: "cash", receivedOn: today() })).body).id;
    expect(codeOf((await post(`${base()}/invoices/${id}/void`, world.users.desk, { reason: "Fictional mistake" })).body)).toBe("invoice_has_payments");
    expect((await post(`${base()}/invoices/${id}/payments/${payment}/reverse`, world.users.desk, { reason: "x" })).status).toBe(400);
    expect((await post(`${base()}/invoices/${id}/payments/${payment}/reverse`, world.users.desk, { reason: "Recorded twice" })).status).toBe(204);
    expect((await post(`${base()}/invoices/${id}/void`, world.users.desk, { reason: "Wrong fee" })).status).toBe(204);

    const fresh = await post(`${base()}/invoices/${id}/reissue`, world.users.desk);
    expect(fresh.status).toBe(201);
    const reissued = invoiceDetailSchema.parse((await get(`${base()}/invoices/${fresh.body.id}`, world.users.desk)).body);
    expect(reissued).toMatchObject({ status: "draft", replacesInvoiceId: id, replacesNumber: expect.stringMatching(/^INV\//) });
    const voided = invoiceDetailSchema.parse((await get(`${base()}/invoices/${id}`, world.users.desk)).body);
    expect(voided).toMatchObject({ status: "void", voidReason: "Wrong fee", replacedById: fresh.body.id });
    expect(voided.payments[0].reverseReason).toBe("Recorded twice");
  });

  it("lets clinicians read their own clients' invoices but not write any", async () => {
    const { client, session } = await clientWithSession();
    const id = await draftFor(client, [{ sessionId: session }]);
    expect((await get(`${base()}/invoices/${id}`, world.users.clin1)).status).toBe(200);
    expect((await get(`${base()}/invoices/${id}`, world.users.clin2)).status).toBe(404);
    expect((await post(`${base()}/invoices/${id}/issue`, world.users.clin1)).status).toBe(403);
    expect((await post(`${base()}/invoices`, world.users.clin1, { clientId: client, lines: [{ description: "Fictional", amountPaise: 1 }] })).status).toBe(403);
  });

  it("doesn't reach another practice's invoices through this practice's address", async () => {
    const { client, session } = await clientWithSession();
    const id = await draftFor(client, [{ sessionId: session }]);
    const res = await post(`/v1/practices/${world.tenants.B}/invoices/${id}/issue`, world.users.ownerB);
    expect(res.status).toBe(404);
    expect((await get(`${base()}/invoices/${id}`, world.users.ownerB)).status).toBe(404);
  });

  it("validates input before it reaches the database", async () => {
    const { client } = await clientWithSession();
    for (const body of [
      { clientId: client, lines: [] },
      { clientId: client, lines: [{ description: "No amount" }] },
      { clientId: client, lines: [{ description: "Too much", amountPaise: 10_000_001 }] },
      { clientId: "nope", lines: [{ description: "Fictional", amountPaise: 1 }] },
      { clientId: client, lines: [{ description: "Fictional", amountPaise: 1 }], total: 0 },
    ]) {
      const res = await post(`${base()}/invoices`, world.users.desk, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    const sessionOfOther = (await clientWithSession()).session;
    const res = await post(`${base()}/invoices`, world.users.desk, { clientId: client, lines: [{ sessionId: sessionOfOther }] });
    expect(res.status).toBe(422);
    expect(codeOf(res.body)).toBe("session_not_billable");
  });
});
