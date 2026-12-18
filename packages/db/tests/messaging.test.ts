/**
 * Messages and reminders.
 *
 * A client's agreement to messages is recorded per channel, by staff who can
 * see the client, with how they agreed. Nothing is sent without it. Only
 * owners and admins choose reminder timing. The reminder job runs as
 * kashcare_messenger, queues each reminder once, skips demo practices and
 * practices with reminders off, and retries a failed send three times.
 * Staff send only links they may send, for that client; the stored text
 * never holds a link's secret; and front desk never sees clinical links in
 * a client's message history.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { asAnon, asUser, errorOf, rowsAs, type TestUser } from "./harness";
import { buildWorld, type World } from "./fixtures";

let w: World;
const PHQ9 = "00000000-0000-4000-8000-000000000009";
const PDF = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.from("fictional worksheet body\n%%EOF")]);

beforeAll(async () => {
  w = await buildWorld();
});

const call = (user: TestUser, sql: string, params: unknown[] = []) => asUser(w.db, user, (tx) => tx.query(sql, params));
const one = async <T = Record<string, unknown>>(user: TestUser, sql: string, params: unknown[] = []) =>
  (await rowsAs<T>(w.db, user, sql, params))[0];

function asMessenger<T>(db: PGlite, sql: string, params: unknown[] = []) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "kashcare_messenger" })]);
    await tx.exec("set local role kashcare_messenger");
    return (await tx.query<T>(sql, params)).rows;
  });
}

type Claimed = { id: string; channel: string; to_address: string; body: string };
const claim = (limit = 500) => asMessenger<Claimed>(w.db, "select * from kashcare_messaging.claim_due_reminders($1)", [limit]);
const record = (id: string, ref: string | null, error: string | null) =>
  asMessenger<{ ok: boolean }>(w.db, "select kashcare_messaging.record_result($1, $2, $3) as ok", [id, ref, error]).then((r) => r[0].ok);
/** Read messages as the test superuser: the table has no grants. */
const messagesOf = (client: string) =>
  w.db.query<{ id: string; kind: string; channel: string; reminder: string | null; status: string; attempts: number; body: string; error: string | null; to_address: string }>(
    "select * from kashcare.messages where client_id = $1 order by created_at", [client]).then((r) => r.rows);

type ClientOptions = { tenant?: string; clinician?: TestUser; by?: TestUser; phone?: string | null; email?: string | null; name?: string };
async function newClient(o: ClientOptions = {}) {
  const id = randomUUID();
  await call(o.by ?? w.users.desk, "insert into kashcare.clients (id, tenant_id, first_name, last_name, primary_clinician_id, phone, email) values ($1, $2, $3, 'Testperson', $4, $5, $6)", [
    id, o.tenant ?? w.tenants.A, o.name ?? "Fictional", (o.clinician ?? w.users.clin1).id,
    o.phone === undefined ? "+91 98765 43210" : o.phone, o.email === undefined ? "fictional.client@example.test" : o.email,
  ]);
  return id;
}
const agree = (client: string, whatsapp = true, email = true, how: string | null = "in_person", user = w.users.desk, tenant = w.tenants.A) =>
  call(user, "select kashcare.set_contact_preferences($1, $2, $3, $4, $5)", [tenant, client, whatsapp, email, how]);
const prefs = (client: string, user = w.users.desk, tenant = w.tenants.A) =>
  one<{ whatsapp: boolean; email: boolean; how_agreed: string | null; recorded_by_name: string | null; phone_hint: string | null; email_hint: string | null }>(
    user, "select * from kashcare.contact_preferences($1, $2)", [tenant, client]);
const setReminders = (value: string, user = w.users.adminA, tenant = w.tenants.A) =>
  call(user, "select kashcare.update_reminder_settings($1, $2)", [tenant, value]);

/** A short session for `client` starting about `minutes` from now (a step later each time, so none overlap). */
let step = 0;
async function sessionIn(client: string, minutes: number, o: { tenant?: string; by?: TestUser; clinician?: TestUser } = {}) {
  const id = randomUUID();
  step += 2;
  await call(o.by ?? w.users.desk, `insert into kashcare.sessions (id, tenant_id, clinician_id, starts_at, ends_at)
    values ($1, $2, $3, now() + make_interval(mins => $4), now() + make_interval(mins => $4 + 1))`, [
    id, o.tenant ?? w.tenants.A, (o.clinician ?? w.users.clin1).id, minutes + step,
  ]);
  await call(o.by ?? w.users.desk, "insert into kashcare.session_participants (tenant_id, session_id, client_id) values ($1, $2, $3)", [
    o.tenant ?? w.tenants.A, id, client,
  ]);
  return id;
}

const sendLink = (client: string, kind: string, token: string, channel = "whatsapp", user = w.users.clin1) =>
  one<{ id: string; to_address: string; body: string }>(user, "select * from kashcare.send_link_message($1, $2, $3, $4, $5)", [
    w.tenants.A, client, kind, token, channel,
  ]);
const history = (client: string, user = w.users.clin1) =>
  rowsAs<{ id: string; kind: string; to_hint: string; body: string; status: string }>(w.db, user, "select * from kashcare.list_client_messages($1, $2)", [w.tenants.A, client]);

async function assessmentLink(client: string) {
  const episode = randomUUID();
  await call(w.users.clin1, "insert into kashcare.episodes (id, tenant_id, client_id, primary_clinician_id) values ($1, $2, $3, $4)", [
    episode, w.tenants.A, client, w.users.clin1.id,
  ]);
  return one<{ token: string }>(w.users.clin1, "select * from kashcare.create_assessment_link($1, $2, 7)", [episode, PHQ9]).then((r) => r.token);
}
async function paymentLink(client: string) {
  const { id } = await one<{ id: string }>(w.users.desk, "select kashcare.create_invoice($1, $2, $3::jsonb) as id", [
    w.tenants.A, client, JSON.stringify([{ description: "Fictional session", amountPaise: 120000 }]),
  ]);
  await call(w.users.desk, "select kashcare.issue_invoice($1)", [id]);
  return one<{ token: string }>(w.users.desk, "select * from kashcare.create_payment_link($1)", [id]).then((r) => r.token);
}
let resourceId = "";
async function resourceLink(client: string) {
  if (!resourceId) {
    resourceId = await one<{ id: string }>(w.users.clin1, "select kashcare.create_resource($1, 'file', 'Fictional worksheet', null, 'own_work', null, null, 'worksheet.pdf', $2) as id", [
      w.tenants.A, PDF,
    ]).then((r) => r.id);
  }
  return one<{ token: string }>(w.users.clin1, "select * from kashcare.share_resource($1, $2, 30)", [resourceId, client]).then((r) => r.token);
}

describe("contact preferences", () => {
  it("default to no messages, with hints of the address on file", async () => {
    const client = await newClient();
    expect(await prefs(client)).toMatchObject({ whatsapp: false, email: false, how_agreed: null, phone_hint: "••3210", email_hint: "f•••@example.test" });
  });

  it("are recorded by staff who can see the client, with how the client agreed", async () => {
    const client = await newClient();
    await agree(client, true, false, "phone");
    expect(await prefs(client, w.users.clin1)).toMatchObject({ whatsapp: true, email: false, how_agreed: "phone", recorded_by_name: "Test front_desk" });
    // Turning everything off clears how they agreed.
    await agree(client, false, false, null, w.users.clin1);
    expect(await prefs(client)).toMatchObject({ whatsapp: false, email: false, how_agreed: null });
  });

  it("need how the client agreed, and an address for each channel", async () => {
    const client = await newClient({ email: null });
    expect(await errorOf(agree(client, true, false, null))).toBe("how_agreed_required");
    expect(await errorOf(agree(client, true, false, "carrier_pigeon"))).toBe("how_agreed_required");
    expect(await errorOf(agree(client, false, true, "written"))).toBe("email_missing");
    const noPhone = await newClient({ phone: null });
    expect(await errorOf(agree(noPhone, true, false, "written"))).toBe("phone_missing");
  });

  it("are hidden from staff who can't see the client and from other practices", async () => {
    const client = await newClient();
    // Clinician 2 isn't on this client's team.
    for (const user of [w.users.clin2, w.users.ownerB]) {
      expect(await errorOf(prefs(client, user))).toBe("not_found");
      expect(await errorOf(agree(client, true, true, "in_person", user))).toBe("not_found");
    }
  });

  it("can't be read or written directly", async () => {
    const client = await newClient();
    await agree(client);
    expect(await errorOf(call(w.users.desk, "select * from kashcare.client_contact_preferences"))).toMatch(/permission denied/);
    expect(await errorOf(call(w.users.desk, "update kashcare.client_contact_preferences set email = false"))).toMatch(/permission denied/);
    expect(await errorOf(asAnon(w.db, (tx) => tx.query("select kashcare.contact_preferences($1, $2)", [w.tenants.A, client])))).toMatch(/permission denied/);
  });

  it("changes are audited", async () => {
    const client = await newClient();
    await agree(client, true, true, "online_form");
    const { rows } = await w.db.query("select changed_fields from kashcare.audit_events where entity_type = 'client_contact_preferences' and tenant_id = $1", [w.tenants.A]);
    expect(rows.length).toBeGreaterThan(0);
  });
});

describe("reminder settings", () => {
  it("start off, are read by staff and changed only by owners and admins", async () => {
    expect((await one<{ r: string }>(w.users.ownerB, "select kashcare.reminder_settings($1) as r", [w.tenants.B])).r).toBe("off");
    expect((await one<{ r: string }>(w.users.desk, "select kashcare.reminder_settings($1) as r", [w.tenants.A])).r).toBe("off");
    for (const user of [w.users.clin1, w.users.desk]) {
      expect(await errorOf(setReminders("24h", user))).toBe("forbidden");
    }
    expect(await errorOf(setReminders("24h", w.users.ownerB))).toBe("not_found");
    expect(await errorOf(setReminders("weekly"))).toBe("reminders_invalid");
    await setReminders("24h", w.users.ownerA);
    expect((await one<{ r: string }>(w.users.clin1, "select kashcare.reminder_settings($1) as r", [w.tenants.A])).r).toBe("24h");
    await setReminders("off");
  });
});

describe("the reminder job", () => {
  it("queues nothing while a practice has reminders off", async () => {
    await setReminders("off");
    const client = await newClient();
    await agree(client);
    await sessionIn(client, 20 * 60);
    await claim();
    expect(await messagesOf(client)).toHaveLength(0);
  });

  it("queues a 24-hour reminder once per channel the client agreed to, with neutral text", async () => {
    await setReminders("24h");
    const client = await newClient({ name: "Reminded" });
    await agree(client, true, false, "in_person");
    await sessionIn(client, 20 * 60);
    const claimed = (await claim()).filter((m) => m.to_address === "+91 98765 43210");
    const mine = await messagesOf(client);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ kind: "appointment_reminder", channel: "whatsapp", reminder: "24h", attempts: 1, status: "queued" });
    expect(claimed.map((m) => m.id)).toContain(mine[0].id);
    expect(mine[0].body).toMatch(/^Fictional Clinic A: a reminder of your appointment on \w{3} \d{1,2} \w{3}, \d{1,2}:\d{2} [ap]m\. To change it, contact the practice\.$/);
    expect(mine[0].body).not.toMatch(/Reminded|Testperson/);

    // Running again (or from another API process) doesn't queue it twice.
    await claim();
    await claim();
    expect(await messagesOf(client)).toHaveLength(1);
  });

  it("waits until 24 hours before, and skips sessions under 3 hours away", async () => {
    await setReminders("24h");
    const later = await newClient();
    await agree(later);
    await sessionIn(later, 30 * 60);
    const soon = await newClient();
    await agree(soon);
    await sessionIn(soon, 2 * 60);
    await claim();
    expect(await messagesOf(later)).toHaveLength(0);
    expect(await messagesOf(soon)).toHaveLength(0);
  });

  it("adds a 2-hour reminder only when the practice chose both", async () => {
    await setReminders("24h");
    const client = await newClient();
    await agree(client, false, true, "written");
    await sessionIn(client, 90);
    await claim();
    expect(await messagesOf(client)).toHaveLength(0);

    await setReminders("24h_2h");
    await claim();
    const mine = await messagesOf(client);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ channel: "email", reminder: "2h", to_address: "fictional.client@example.test" });
    await setReminders("off");
  });

  it("skips clients without permission, cancelled sessions, and archived clients", async () => {
    await setReminders("24h");
    const noConsent = await newClient();
    await sessionIn(noConsent, 20 * 60);

    const cancelled = await newClient();
    await agree(cancelled);
    const session = await sessionIn(cancelled, 20 * 60);
    await call(w.users.desk, "update kashcare.sessions set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Fictional' where id = $1", [session]);

    const archived = await newClient();
    await agree(archived);
    await sessionIn(archived, 20 * 60);
    await w.db.query("update kashcare.clients set status = 'archived' where id = $1", [archived]);

    await claim();
    for (const client of [noConsent, cancelled, archived]) expect(await messagesOf(client)).toHaveLength(0);
    await setReminders("off");
  });

  it("never reminds a demo practice's clients", async () => {
    const demo = randomUUID();
    const client = randomUUID();
    await w.db.query("insert into kashcare.tenants (id, name, slug, type, is_demo, reminders) values ($1, 'Fictional Demo', 'fictional-demo-msg', 'solo', true, '24h')", [demo]);
    await w.db.query("insert into kashcare.tenant_memberships (tenant_id, user_id, roles) values ($1, $2, '{owner,clinician}')", [demo, w.users.ownerB.id]);
    await w.db.query("insert into kashcare.clients (id, tenant_id, first_name, phone) values ($1, $2, 'Demo', '+910000000009')", [client, demo]);
    await w.db.query("insert into kashcare.client_contact_preferences (tenant_id, client_id, whatsapp, how_agreed) values ($1, $2, true, 'in_person')", [demo, client]);
    const session = randomUUID();
    await w.db.query("insert into kashcare.sessions (id, tenant_id, clinician_id, starts_at, ends_at) values ($1, $2, $3, now() + interval '20 hours', now() + interval '21 hours')", [
      session, demo, w.users.ownerB.id,
    ]);
    await w.db.query("insert into kashcare.session_participants (tenant_id, session_id, client_id) values ($1, $2, $3)", [demo, session, client]);
    await claim();
    expect(await messagesOf(client)).toHaveLength(0);
  });

  it("records a send, and retries a failure until the third attempt", async () => {
    await setReminders("24h");
    const sent = await newClient();
    await agree(sent, true, false, "phone");
    await sessionIn(sent, 21 * 60);
    const failing = await newClient({ phone: "+91 90000 11111" });
    await agree(failing, true, false, "phone");
    await sessionIn(failing, 22 * 60);
    await claim();

    const [ok] = await messagesOf(sent);
    expect(await record(ok.id, "msg_fictional_1", null)).toBe(true);
    expect((await messagesOf(sent))[0]).toMatchObject({ status: "sent" });
    // Once sent, nothing changes it again.
    expect(await record(ok.id, "msg_other", null)).toBe(false);

    const [bad] = await messagesOf(failing);
    await record(bad.id, null, "Fictional provider error");
    expect((await messagesOf(failing))[0]).toMatchObject({ status: "queued", attempts: 1, error: "Fictional provider error" });
    for (let attempt = 2; attempt <= 3; attempt += 1) {
      const again = await claim();
      expect(again.map((m) => m.id)).toContain(bad.id);
      await record(bad.id, null, "Fictional provider error");
    }
    expect((await messagesOf(failing))[0]).toMatchObject({ status: "failed", attempts: 3 });
    expect((await claim()).map((m) => m.id)).not.toContain(bad.id);
    await setReminders("off");
  });

  it("is the only thing the messenger role can do, and only it can do it", async () => {
    expect(await errorOf(call(w.users.ownerA, "select * from kashcare_messaging.claim_due_reminders(10)"))).toMatch(/permission denied/);
    expect(await errorOf(asAnon(w.db, (tx) => tx.query("select * from kashcare_messaging.claim_due_reminders(10)")))).toMatch(/permission denied/);
    expect(await errorOf(asMessenger(w.db, "select * from kashcare.messages"))).toMatch(/permission denied/);
    expect(await errorOf(asMessenger(w.db, "select * from kashcare.clients"))).toMatch(/permission denied/);
    expect(await errorOf(asMessenger(w.db, "select kashcare.reminder_settings($1)", [w.tenants.A]))).toMatch(/permission denied/);
    const { rows } = await w.db.query<Record<string, boolean>>(
      `select pg_has_role('kashcare_api', 'kashcare_messenger', 'MEMBER') as api_member,
              pg_has_role('kashcare_messenger', 'authenticated', 'MEMBER') as authenticated,
              (select rolcanlogin or rolbypassrls or rolsuper from pg_roles where rolname = 'kashcare_messenger') as privileged`);
    expect(rows[0]).toEqual({ api_member: true, authenticated: false, privileged: false });
  });
});

describe("sending links", () => {
  it("queues an assessment link without its secret, to an address the client agreed to", async () => {
    const client = await newClient();
    await agree(client, true, true, "in_person");
    const token = await assessmentLink(client);
    const message = await sendLink(client, "assessment_link", token, "email");
    expect(message.to_address).toBe("fictional.client@example.test");
    expect(message.body).toMatch(/^Fictional Clinic A has sent you a short questionnaire to fill in: \[link\] It works once, until \d{1,2} \w{3} \d{4}\.$/);
    expect(message.body).not.toMatch(/PHQ|depress/i);
    const stored = await messagesOf(client);
    expect(stored).toHaveLength(1);
    expect(JSON.stringify(stored)).not.toContain(token);

    await call(w.users.clin1, "select kashcare.finish_link_message($1, 'msg_fictional', null)", [message.id]);
    expect((await messagesOf(client))[0]).toMatchObject({ status: "sent", attempts: 1 });
    // Only once, and only by the sender.
    expect(await errorOf(call(w.users.clin1, "select kashcare.finish_link_message($1, 'x', null)", [message.id]))).toBe("not_found");
  });

  it("a failed send is recorded as failed", async () => {
    const client = await newClient();
    await agree(client);
    const message = await sendLink(client, "resource_link", await resourceLink(client));
    expect(await errorOf(call(w.users.desk, "select kashcare.finish_link_message($1, null, 'x')", [message.id]))).toBe("not_found");
    await call(w.users.clin1, "select kashcare.finish_link_message($1, null, 'Fictional provider error')", [message.id]);
    expect((await messagesOf(client))[0]).toMatchObject({ status: "failed", error: "Fictional provider error" });
  });

  it("refuses without the client's permission for that channel", async () => {
    const client = await newClient();
    const token = await assessmentLink(client);
    expect(await errorOf(sendLink(client, "assessment_link", token))).toBe("contact_not_allowed");
    await agree(client, false, true, "written");
    expect(await errorOf(sendLink(client, "assessment_link", token, "whatsapp"))).toBe("contact_not_allowed");
    expect(await errorOf(sendLink(client, "assessment_link", token, "sms"))).toBe("channel_invalid");
  });

  it("sends a payment link for billing staff, and a resource link for the care team", async () => {
    const client = await newClient();
    await agree(client);
    const pay = await paymentLink(client);
    expect(await errorOf(sendLink(client, "payment_link", pay, "whatsapp", w.users.clin1))).toBe("link_not_found");
    const sent = await sendLink(client, "payment_link", pay, "whatsapp", w.users.desk);
    expect(sent.body).toMatch(/^Fictional Clinic A has sent you a link to pay invoice \S+: \[link\] It works until /);

    const share = await resourceLink(client);
    expect(await errorOf(sendLink(client, "resource_link", share, "email", w.users.desk))).toBe("link_not_found");
    const shared = await sendLink(client, "resource_link", share, "email");
    expect(shared.body).toMatch(/^Fictional Clinic A has shared something with you: \[link\] It works until /);
    expect(shared.body).not.toMatch(/worksheet/i);
  });

  it("refuses a secret that isn't a live link for this client", async () => {
    const client = await newClient();
    const other = await newClient();
    await agree(client);
    await agree(other);
    const token = await assessmentLink(other);
    expect(await errorOf(sendLink(client, "assessment_link", token))).toBe("link_not_found");
    expect(await errorOf(sendLink(client, "assessment_link", "0".repeat(64)))).toBe("link_not_found");
    // A payment link's secret can't pass as an assessment link.
    expect(await errorOf(sendLink(client, "assessment_link", await paymentLink(client)))).toBe("link_not_found");
    expect(await errorOf(sendLink(client, "letter", token))).toBe("message_kind_invalid");
    // Cancelled links can't be sent.
    const mine = await assessmentLink(client);
    await w.db.query("update kashcare.assessment_links set revoked_at = now() where token_hash = kashcare_private.link_token_hash($1)", [mine]);
    expect(await errorOf(sendLink(client, "assessment_link", mine))).toBe("link_not_found");
  });

  it("limits link messages to 20 a client an hour", async () => {
    const client = await newClient();
    await agree(client);
    const token = await resourceLink(client);
    for (let i = 0; i < 20; i += 1) await sendLink(client, "resource_link", token);
    expect(await errorOf(sendLink(client, "resource_link", token))).toBe("too_many_messages");
  });

  it("history shows clinical links only to the care team", async () => {
    const client = await newClient();
    await agree(client);
    await sendLink(client, "assessment_link", await assessmentLink(client));
    await sendLink(client, "payment_link", await paymentLink(client), "email", w.users.desk);
    const team = await history(client);
    expect(team.map((m) => m.kind).sort()).toEqual(["assessment_link", "payment_link"]);
    expect(team.find((m) => m.kind === "assessment_link")?.to_hint).toBe("••3210");
    expect((await history(client, w.users.desk)).map((m) => m.kind)).toEqual(["payment_link"]);
    expect((await history(client, w.users.ownerA)).map((m) => m.kind)).toEqual(["payment_link"]);
    for (const user of [w.users.clin2, w.users.ownerB]) {
      expect(await errorOf(history(client, user))).toBe("not_found");
    }
  });

  it("messages can't be read or changed directly", async () => {
    const client = await newClient();
    await agree(client);
    const { id } = await sendLink(client, "resource_link", await resourceLink(client));
    expect(await errorOf(call(w.users.clin1, "select * from kashcare.messages"))).toMatch(/permission denied/);
    expect(await errorOf(w.db.query("update kashcare.messages set body = 'changed' where id = $1", [id]))).toBe("message_immutable");
    expect(await errorOf(w.db.query("insert into kashcare.messages (tenant_id, client_id, channel, kind, to_address, body) values ($1, $2, 'email', 'resource_link', 'x@example.test', $3)", [
      w.tenants.A, client, `Open ${"a".repeat(64)}`,
    ]))).toMatch(/check constraint/);
  });
});
