/**
 * Messages and reminders through the API, on the real migrations, with the
 * mock sender: contact preferences, reminder settings, sending a link, and
 * the reminder job.
 */
import { buildWorld, type World } from "@kashcare/db/fixtures";
import { rowsAs } from "@kashcare/db/testing";
import type { NestExpressApplication } from "@nestjs/platform-express";
import {
  apiErrorSchema,
  clientMessageSchema,
  clientMessagesResponseSchema,
  contactPreferencesSchema,
  reminderSettingsSchema,
} from "@kashcare/shared";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { MockSender, type Messaging } from "../src/messaging/sender.js";
import { MESSAGING } from "../src/tokens.js";
import { APP_ORIGIN, signingKeys, startApi, userClaims, type TestUser } from "./support.js";

let world: World;
let app: NestExpressApplication;
let server: ReturnType<NestExpressApplication["getHttpServer"]>;
let keys: Awaited<ReturnType<typeof signingKeys>>;
let messaging: Messaging;

const auth = async (user: TestUser) => `Bearer ${await keys.sign(userClaims(user))}`;
const clientBase = (client = world.ids.clientA) => `/v1/practices/${world.tenants.A}/clients/${client}`;
const settings = () => `/v1/practices/${world.tenants.A}/reminder-settings`;
const codeOf = (body: unknown) => apiErrorSchema.parse(body).error.code;
const outbox = () => (messaging.sender as MockSender).outbox();
const PHQ9 = "00000000-0000-4000-8000-000000000009";

const get = async (user: TestUser, path: string) => request(server).get(path).set("Authorization", await auth(user));
const put = async (user: TestUser, path: string, body: object) => request(server).put(path).set("Authorization", await auth(user)).send(body);
const post = async (user: TestUser, path: string, body: object) => request(server).post(path).set("Authorization", await auth(user)).send(body);

const assessmentToken = () =>
  rowsAs<{ token: string }>(world.db, world.users.clin1, "select * from kashcare.create_assessment_link($1, $2, 7)", [world.ids.episodeA, PHQ9]).then((r) => r[0].token);

beforeAll(async () => {
  world = await buildWorld();
  keys = await signingKeys();
  ({ app, server } = await startApi(world.db, keys.verifier));
  messaging = app.get<Messaging>(MESSAGING);
});
afterAll(async () => {
  await app.close();
  await world.db.close();
});

describe("contact preferences", () => {
  it("start with nothing agreed, and show only a hint of the number", async () => {
    const res = await get(world.users.desk, `${clientBase()}/contact-preferences`);
    expect(res.status).toBe(200);
    expect(contactPreferencesSchema.parse(res.body)).toEqual({
      whatsapp: false, email: false, howAgreed: null, recordedAt: null, recordedByName: null, phoneHint: "••0001", emailHint: null,
    });
    expect(JSON.stringify(res.body)).not.toContain("+910000000001");
  });

  it("are recorded with how the client agreed", async () => {
    expect(codeOf((await put(world.users.desk, `${clientBase()}/contact-preferences`, { whatsapp: true, email: false, howAgreed: null })).body)).toBe("invalid_request");
    const missing = await put(world.users.desk, `${clientBase()}/contact-preferences`, { whatsapp: true, email: true, howAgreed: "in_person" });
    expect(missing.status).toBe(422);
    expect(missing.body.error).toMatchObject({ code: "email_missing", message: "Add the client's email address first." });

    const res = await put(world.users.clin1, `${clientBase()}/contact-preferences`, { whatsapp: true, email: false, howAgreed: "in_person" });
    expect(res.status).toBe(200);
    expect(contactPreferencesSchema.parse(res.body)).toMatchObject({ whatsapp: true, howAgreed: "in_person", recordedByName: "Test clinician" });
  });

  it("are hidden from a clinician not on the client's team and from other practices", async () => {
    expect((await get(world.users.clin2, `${clientBase()}/contact-preferences`)).status).toBe(404);
    expect((await get(world.users.ownerB, `${clientBase()}/contact-preferences`)).status).toBe(404);
    expect((await put(world.users.clin2, `${clientBase()}/contact-preferences`, { whatsapp: false, email: false, howAgreed: null })).status).toBe(404);
  });
});

describe("reminder settings", () => {
  it("are read by staff, with whether a sender is set up, and changed by owners and admins only", async () => {
    const read = await get(world.users.desk, settings());
    expect(reminderSettingsSchema.parse(read.body)).toEqual({ reminders: "off", messaging: "mock" });
    expect((await put(world.users.desk, settings(), { reminders: "24h" })).status).toBe(403);
    expect((await put(world.users.clin1, settings(), { reminders: "24h" })).status).toBe(403);
    expect((await put(world.users.adminA, settings(), { reminders: "weekly" })).status).toBe(400);
    expect((await put(world.users.adminA, settings(), { reminders: "24h_2h" })).status).toBe(204);
    expect(reminderSettingsSchema.parse((await get(world.users.clin1, settings())).body).reminders).toBe("24h_2h");
    expect((await put(world.users.ownerA, settings(), { reminders: "off" })).status).toBe(204);
  });
});

describe("sending a link", () => {
  it("sends it with the full address, and keeps only the text without it", async () => {
    const token = await assessmentToken();
    const before = outbox().length;
    const res = await post(world.users.clin1, `${clientBase()}/messages`, { kind: "assessment_link", token, channel: "whatsapp" });
    expect(res.status).toBe(201);
    const message = clientMessageSchema.parse(res.body);
    expect(message).toMatchObject({ kind: "assessment_link", channel: "whatsapp", status: "sent", toHint: "••0001", createdByName: "Test clinician" });
    expect(message.body).toContain("[link]");
    expect(JSON.stringify(res.body)).not.toContain(token);

    const sent = outbox().slice(before);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ channel: "whatsapp", to: "+910000000001" });
    expect(sent[0].body).toContain(`${APP_ORIGIN}/complete#${token}`);
    expect(sent[0].body).not.toContain("[link]");

    const list = clientMessagesResponseSchema.parse((await get(world.users.clin1, `${clientBase()}/messages`)).body);
    expect(list.messages.map((m) => m.id)).toContain(message.id);
    expect(JSON.stringify(list)).not.toContain(token);
  });

  it("refuses a channel the client hasn't agreed to, and a link it can't check", async () => {
    const token = await assessmentToken();
    const email = await post(world.users.clin1, `${clientBase()}/messages`, { kind: "assessment_link", token, channel: "email" });
    expect(email.status).toBe(422);
    expect(codeOf(email.body)).toBe("contact_not_allowed");
    const wrong = await post(world.users.clin1, `${clientBase()}/messages`, { kind: "assessment_link", token: "a".repeat(64), channel: "whatsapp" });
    expect(wrong.status).toBe(404);
    expect(codeOf(wrong.body)).toBe("link_not_found");
    expect((await post(world.users.clin1, `${clientBase()}/messages`, { kind: "assessment_link", token: "short", channel: "whatsapp" })).status).toBe(400);
    // Front desk can't send a clinical link.
    expect((await post(world.users.desk, `${clientBase()}/messages`, { kind: "assessment_link", token, channel: "whatsapp" })).status).toBe(404);
  });

  it("records a failed send as failed, and shows front desk no clinical links", async () => {
    const token = await assessmentToken();
    (messaging.sender as MockSender).failNext = 1;
    const res = await post(world.users.clin1, `${clientBase()}/messages`, { kind: "assessment_link", token, channel: "whatsapp" });
    expect(res.status).toBe(201);
    expect(clientMessageSchema.parse(res.body)).toMatchObject({ status: "failed", error: "The message couldn't be sent." });
    const desk = clientMessagesResponseSchema.parse((await get(world.users.desk, `${clientBase()}/messages`)).body);
    expect(desk.messages.filter((m) => m.kind === "assessment_link")).toHaveLength(0);
  });

  it("says so when no sender is set up", async () => {
    const off = await startApi(world.db, keys.verifier, { config: { messaging: "off" } });
    const res = await request(off.server)
      .post(`${clientBase()}/messages`)
      .set("Authorization", await auth(world.users.clin1))
      .send({ kind: "assessment_link", token: await assessmentToken(), channel: "whatsapp" });
    expect(res.status).toBe(503);
    expect(codeOf(res.body)).toBe("messaging_off");
    await off.app.close();
  });
});

describe("the reminder job", () => {
  it("sends each due reminder once and records it", async () => {
    await put(world.users.adminA, settings(), { reminders: "24h" });
    // A session for the fictional client tomorrow, inside the 24-hour window.
    await rowsAs(world.db, world.users.desk, `
      with s as (
        insert into kashcare.sessions (tenant_id, clinician_id, starts_at, ends_at)
        values ($1, $2, now() + interval '20 hours', now() + interval '21 hours') returning id
      )
      insert into kashcare.session_participants (tenant_id, session_id, client_id) select $1, s.id, $3 from s`, [
      world.tenants.A, world.users.clin1.id, world.ids.clientA,
    ]);
    const before = outbox().length;
    expect(await messaging.reminders!.runOnce()).toEqual({ sent: 1, failed: 0 });
    const [sent] = outbox().slice(before);
    expect(sent).toMatchObject({ channel: "whatsapp", to: "+910000000001" });
    expect(sent.body).toMatch(/^Fictional Clinic A: a reminder of your appointment on /);
    expect(await messaging.reminders!.runOnce()).toEqual({ sent: 0, failed: 0 });

    const list = clientMessagesResponseSchema.parse((await get(world.users.desk, `${clientBase()}/messages`)).body);
    expect(list.messages.find((m) => m.kind === "appointment_reminder")).toMatchObject({ status: "sent", createdByName: null });
    await put(world.users.adminA, settings(), { reminders: "off" });
  });
});
