/**
 * DPDP data rights: privacy settings, the data request log, client export,
 * erasure with a retention hold, consent language and the public privacy
 * contact. All data is fictional.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { asAnon, asUser, errorOf, rowsAs, type TestUser } from "./harness";
import { buildWorld, type World } from "./fixtures";

let w: World;
beforeAll(async () => {
  w = await buildWorld();
});

const call = (user: TestUser, sql: string, params: unknown[] = []) => asUser(w.db, user, (tx) => tx.query(sql, params));
const one = async <R>(user: TestUser, sql: string, params: unknown[] = []) => (await rowsAs<R>(w.db, user, sql, params))[0];

const istToday = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
function istDay(days: number) {
  const d = new Date(`${istToday()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function newClient(firstName: string, extra: { phone?: string; clinician?: TestUser } = {}) {
  const id = randomUUID();
  await call(w.users.desk,
    "insert into kashcare.clients (id, tenant_id, first_name, last_name, phone, email, emergency_contact_name, primary_clinician_id) values ($1, $2, $3, 'Fictional', $4, 'fictional@example.test', 'FICTIONAL-EMERGENCY', $5)",
    [id, w.tenants.A, firstName, extra.phone ?? "+910000000777", (extra.clinician ?? w.users.clin1).id]);
  return id;
}

async function logRequest(user: TestUser, client: string | null, kind = "access", receivedOn: string | null = null) {
  const row = await one<{ ref: string }>(user,
    "select kashcare.log_data_request($1, $2, $3, 'phone', $4, 'Fictional Requester', 'self', '+910000000777', 'Asked for a copy of their data') as ref",
    [w.tenants.A, client, kind, receivedOn]);
  return row.ref;
}

const requestByRef = async (ref: string) =>
  (await w.db.query<{ id: string; status: string; outcome: string | null; respond_by: Date; received_on: Date }>(
    "select id, status, outcome, respond_by, received_on from kashcare.data_requests where tenant_id = $1 and reference = $2", [w.tenants.A, ref])).rows[0];

const client = async (id: string) =>
  (await w.db.query<Record<string, unknown>>("select * from kashcare.clients where id = $1", [id])).rows[0];

/** Run as the database owner with the erasure functions' system flag on (test setup only). */
async function asSystem(sql: string, params: unknown[] = []) {
  await w.db.transaction(async (tx) => {
    await tx.query("select set_config('kashcare.system', 'on', true)");
    await tx.query(sql, params);
  });
}

describe("practice privacy settings", () => {
  it("owners and admins set the grievance contact and retention period; others can't", async () => {
    await call(w.users.adminA,
      "update kashcare.tenants set grievance_officer_name = 'Fictional Officer', grievance_email = 'privacy@example.test', grievance_phone = '+911234567890', retention_years = 5 where id = $1",
      [w.tenants.A]);
    const t = (await w.db.query<{ retention_years: number; grievance_officer_name: string }>("select retention_years, grievance_officer_name from kashcare.tenants where id = $1", [w.tenants.A])).rows[0];
    expect(t).toEqual({ retention_years: 5, grievance_officer_name: "Fictional Officer" });

    const desk = await asUser(w.db, w.users.desk, (tx) => tx.query("update kashcare.tenants set retention_years = 9 where id = $1", [w.tenants.A]));
    expect(desk.affectedRows).toBe(0);
    expect(await errorOf(call(w.users.adminA, "update kashcare.tenants set retention_years = 0 where id = $1", [w.tenants.A]))).toMatch(/check constraint/);
    expect(await errorOf(call(w.users.adminA, "update kashcare.tenants set grievance_email = 'not-an-email' where id = $1", [w.tenants.A]))).toMatch(/check constraint/);
  });
});

describe("data request log", () => {
  it("front desk logs a request with a reference and a respond-by date 30 days on", async () => {
    const c = await newClient("Requester");
    const ref = await logRequest(w.users.desk, c, "access", istDay(-2));
    expect(ref).toMatch(/^DR-\d{4}$/);
    const r = await requestByRef(ref);
    expect(r.status).toBe("open");
    expect((r.respond_by.getTime() - r.received_on.getTime()) / 86_400_000).toBe(30);
  });

  it("clinicians log requests only for their own clients; grievances need no client", async () => {
    const c = await newClient("TeamOnly");
    expect(await logRequest(w.users.clin1, c, "correction")).toMatch(/^DR-/);
    expect(await errorOf(logRequest(w.users.clin2, c, "correction"))).toBe("forbidden");
    expect(await logRequest(w.users.clin2, null, "grievance")).toMatch(/^DR-/);
    expect(await errorOf(logRequest(w.users.desk, null, "erasure"))).toMatch(/check constraint/);
    expect(await errorOf(logRequest(w.users.desk, c, "access", istDay(2)))).toBe("received_in_future");
    expect(await errorOf(logRequest(w.users.ownerB, c, "access"))).toBe("forbidden");
  });

  it("lists every request for front office and only their own clients' for a clinician, and logs the read", async () => {
    const mine = await newClient("ListMine");
    const theirs = await newClient("ListTheirs", { clinician: w.users.clin2 });
    const refMine = await logRequest(w.users.desk, mine);
    const refTheirs = await logRequest(w.users.desk, theirs);

    const desk = await rowsAs<{ reference: string }>(w.db, w.users.desk, "select reference from kashcare.list_data_requests($1)", [w.tenants.A]);
    expect(desk.map((r) => r.reference)).toEqual(expect.arrayContaining([refMine, refTheirs]));
    const clin = await rowsAs<{ reference: string }>(w.db, w.users.clin1, "select reference from kashcare.list_data_requests($1)", [w.tenants.A]);
    expect(clin.map((r) => r.reference)).toContain(refMine);
    expect(clin.map((r) => r.reference)).not.toContain(refTheirs);
    expect(await errorOf(call(w.users.ownerB, "select * from kashcare.list_data_requests($1)", [w.tenants.A]))).toBe("forbidden");

    const reads = await w.db.query("select 1 from kashcare.audit_events where entity_type = 'data_requests' and action = 'read' and actor_id = $1", [w.users.desk.id]);
    expect(reads.rows.length).toBeGreaterThan(0);
  });

  it("closing needs an outcome; erasures close only through the erasure action", async () => {
    const c = await newClient("Closer");
    const ref = await logRequest(w.users.desk, c, "correction");
    const { id } = await requestByRef(ref);
    expect(await errorOf(call(w.users.desk, "select kashcare.close_data_request($1, 'completed', '')", [id]))).toBe("outcome_required");
    expect(await errorOf(call(w.users.clin2, "select kashcare.close_data_request($1, 'completed', 'Phone corrected')", [id]))).toBe("not_found_or_forbidden");
    await call(w.users.desk, "select kashcare.close_data_request($1, 'completed', 'Phone number corrected')", [id]);
    expect((await requestByRef(ref)).status).toBe("completed");
    expect(await errorOf(call(w.users.desk, "select kashcare.close_data_request($1, 'declined', 'Again')", [id]))).toBe("request_already_closed");

    const erasure = (await requestByRef(await logRequest(w.users.desk, c, "erasure"))).id;
    expect(await errorOf(call(w.users.desk, "select kashcare.close_data_request($1, 'completed', 'Done')", [erasure]))).toBe("use_erasure_action");
    await call(w.users.desk, "select kashcare.close_data_request($1, 'declined', 'Records under a legal hold (fictional)')", [erasure]);
  });

  it("signed-in users can't touch the table directly", async () => {
    expect(await errorOf(call(w.users.adminA, "select * from kashcare.data_requests"))).toMatch(/permission denied/);
    expect(await errorOf(call(w.users.adminA,
      "insert into kashcare.data_requests (tenant_id, reference, kind, received_via, received_on, respond_by, requester_name, summary) values ($1, 'DR-9999', 'grievance', 'phone', current_date, current_date, 'X Y', 'Direct')",
      [w.tenants.A]))).toMatch(/permission denied/);
  });
});

describe("client export", () => {
  it("front desk gets the administrative record without clinical content", async () => {
    const data = (await one<{ data: Record<string, unknown> }>(w.users.desk, "select kashcare.export_client_data($1, 'Access request DR-0001') as data", [w.ids.clientA])).data;
    expect(data.format).toBe("kashcare-client-export-v2");
    expect((data.client as Record<string, unknown>).first_name).toBe("Asha");
    expect(data.clinical_records_included).toBe(false);
    expect(data).not.toHaveProperty("episodes");
    expect(JSON.stringify(data)).not.toContain("FICTIONAL-CONCERN-A");
  });

  it("the care team also gets episodes and signed notes, never drafts", async () => {
    const c = await newClient("Exported");
    const episode = randomUUID();
    const signed = randomUUID();
    await call(w.users.clin1, "insert into kashcare.episodes (id, tenant_id, client_id, primary_clinician_id, presenting_concern) values ($1, $2, $3, $4, 'FICTIONAL-EXPORT-CONCERN')", [
      episode, w.tenants.A, c, w.users.clin1.id]);
    await call(w.users.clin1, "insert into kashcare.notes (id, tenant_id, client_id, episode_id, author_id, content) values ($1, $2, $3, $4, $5, '{\"subjective\": \"FICTIONAL-SIGNED-TEXT\"}')", [
      signed, w.tenants.A, c, episode, w.users.clin1.id]);
    await call(w.users.clin1, "select kashcare.sign_note($1)", [signed]);
    await call(w.users.clin1, "insert into kashcare.notes (tenant_id, client_id, episode_id, author_id, content) values ($1, $2, $3, $4, '{\"subjective\": \"FICTIONAL-DRAFT-TEXT\"}')", [
      w.tenants.A, c, episode, w.users.clin1.id]);

    const data = (await one<{ data: Record<string, unknown> }>(w.users.clin1, "select kashcare.export_client_data($1, 'Access request') as data", [c])).data;
    const text = JSON.stringify(data);
    expect(data.clinical_records_included).toBe(true);
    expect(text).toContain("FICTIONAL-EXPORT-CONCERN");
    expect(text).toContain("FICTIONAL-SIGNED-TEXT");
    expect(text).not.toContain("FICTIONAL-DRAFT-TEXT");
  });

  it("includes what was billed, paid online, reversed and refunded, and when payment links were made", async () => {
    const c = await newClient("Billed");
    const { id: invoice } = await one<{ id: string }>(w.users.desk, "select kashcare.create_invoice($1, $2, $3::jsonb) as id", [
      w.tenants.A, c, JSON.stringify([{ description: "Fictional individual session", amountPaise: 200000 }, { description: "Fictional report", amountPaise: 50000, waived: true }]),
    ]);
    await call(w.users.desk, "select kashcare.issue_invoice($1)", [invoice]);
    const link = await one<{ token: string }>(w.users.desk, "select * from kashcare.create_payment_link($1)", [invoice]);
    const { id: payment } = await one<{ id: string }>(w.users.desk,
      "select kashcare.record_payment($1, 200000, 'upi', kashcare_private.ist_today(), 'FICTIONAL-UPI-REF') as id", [invoice]);
    await call(w.users.desk, "select * from kashcare.refund_payment($1, 30000, 'Fictional shorter session', 'upi')", [payment]);

    const data = (await one<{ data: Record<string, unknown> }>(w.users.desk, "select kashcare.export_client_data($1, 'Access request') as data", [c])).data;
    const [exported] = data.invoices as Record<string, unknown>[];
    expect(exported).toMatchObject({
      status: "partially_paid",
      total_paise: 200000,
      lines: [
        { description: "Fictional individual session", amount_paise: 200000, waived: false },
        { description: "Fictional report", amount_paise: 50000, waived: true },
      ],
      payments: [
        {
          amount_paise: 200000, method: "upi", paid_online: false, reference: "FICTIONAL-UPI-REF", reversed_at: null,
          refunds: [{ amount_paise: 30000, method: "upi", status: "succeeded", reason: "Fictional shorter session" }],
        },
      ],
      // Still open: ₹1,700 is owed after the refund.
      payment_links: [{ created_at: expect.any(String), expires_at: expect.any(String), cancelled_at: null }],
    });
    // A link's secret, or its hash, never appears.
    expect(JSON.stringify(data)).not.toContain(link.token);
    expect(JSON.stringify(data)).not.toMatch(/token|hash/);
  });

  it("gives the care team the assessment links sent and resources shared; front desk gets neither", async () => {
    const c = await newClient("Shared");
    const episode = randomUUID();
    await call(w.users.clin1, "insert into kashcare.episodes (id, tenant_id, client_id, primary_clinician_id) values ($1, $2, $3, $4)", [episode, w.tenants.A, c, w.users.clin1.id]);
    const sent = await one<{ token: string }>(w.users.clin1, "select * from kashcare.create_assessment_link($1, '00000000-0000-4000-8000-000000000009')", [episode]);
    const { id: resource } = await one<{ id: string }>(w.users.clin1,
      "select kashcare.create_resource($1, 'link', 'Fictional grounding video', null, 'open_licence', null, 'https://example.test/fictional-grounding') as id", [w.tenants.A]);
    const shared = await one<{ token: string }>(w.users.clin1, "select * from kashcare.share_resource($1, $2)", [resource, c]);

    const data = (await one<{ data: Record<string, unknown> }>(w.users.clin1, "select kashcare.export_client_data($1, 'Access request') as data", [c])).data;
    const [ep] = data.episodes as { assessment_links: Record<string, unknown>[] }[];
    expect(ep.assessment_links).toEqual([expect.objectContaining({ scale: expect.stringMatching(/Patient Health Questionnaire/), completed_at: null, cancelled_at: null })]);
    expect(data.shared_resources).toEqual([
      expect.objectContaining({ title: "Fictional grounding video", kind: "link", link: "https://example.test/fictional-grounding", times_opened: 0, cancelled_at: null }),
    ]);
    const text = JSON.stringify(data);
    expect(text).not.toContain(sent.token);
    expect(text).not.toContain(shared.token);

    const desk = (await one<{ data: Record<string, unknown> }>(w.users.desk, "select kashcare.export_client_data($1, 'Access request') as data", [c])).data;
    expect(desk).not.toHaveProperty("shared_resources");
    expect(desk).not.toHaveProperty("episodes");
    expect(String(desk.not_included)).toMatch(/assessment links and resources shared/);
  });

  it("needs a reason, hides other care teams' clients and is logged as an export", async () => {
    expect(await errorOf(call(w.users.desk, "select kashcare.export_client_data($1, '')", [w.ids.clientA]))).toBe("reason_required");
    expect(await errorOf(call(w.users.clin2, "select kashcare.export_client_data($1, 'Curious')", [w.ids.clientA]))).toBe("not_found");
    expect(await errorOf(call(w.users.ownerB, "select kashcare.export_client_data($1, 'Curious')", [w.ids.clientA]))).toBe("not_found");
    const { rows } = await w.db.query<{ reason: string }>(
      "select reason from kashcare.audit_events where action = 'export' and entity_type = 'clients' and entity_id = $1", [w.ids.clientA]);
    expect(rows.map((r) => r.reason)).toContain("Access request DR-0001");
  });
});

describe("erasure", () => {
  async function erasureFor(c: string) {
    return (await requestByRef(await logRequest(w.users.desk, c, "erasure"))).id;
  }

  it("only owners and admins apply it, and only once care has ended", async () => {
    const c = await newClient("NotYet");
    const request = await erasureFor(c);
    expect(await errorOf(call(w.users.desk, "select kashcare.apply_erasure_request($1)", [request]))).toBe("not_found_or_forbidden");

    const episode = randomUUID();
    await call(w.users.clin1, "insert into kashcare.episodes (id, tenant_id, client_id, primary_clinician_id) values ($1, $2, $3, $4)", [episode, w.tenants.A, c, w.users.clin1.id]);
    expect(await errorOf(call(w.users.adminA, "select kashcare.apply_erasure_request($1)", [request]))).toBe("close_episodes_first");
    await call(w.users.clin1, "select kashcare.close_episode($1, 'Fictional closing summary for erasure.')", [episode]);

    const session = randomUUID();
    await call(w.users.desk, "insert into kashcare.sessions (id, tenant_id, clinician_id, starts_at, ends_at) values ($1, $2, $3, now() + interval '500 days', now() + interval '500 days 50 minutes')", [
      session, w.tenants.A, w.users.clin1.id]);
    await call(w.users.desk, "insert into kashcare.session_participants (tenant_id, session_id, client_id) values ($1, $2, $3)", [w.tenants.A, session, c]);
    expect(await errorOf(call(w.users.adminA, "select kashcare.apply_erasure_request($1)", [request]))).toBe("cancel_upcoming_sessions_first");
  });

  it("removes contact details now, restricts the record and holds it for the retention period", async () => {
    const c = await newClient("Erasable", { phone: "+910000000888" });
    const past = randomUUID();
    await call(w.users.desk, "insert into kashcare.sessions (id, tenant_id, clinician_id, starts_at, ends_at, status) values ($1, $2, $3, '2026-01-10 05:00Z', '2026-01-10 05:50Z', 'completed')", [
      past, w.tenants.A, w.users.clin1.id]);
    await call(w.users.desk, "insert into kashcare.session_participants (tenant_id, session_id, client_id) values ($1, $2, $3)", [w.tenants.A, past, c]);
    const request = await erasureFor(c);

    const { until } = await one<{ until: Date }>(w.users.adminA, "select kashcare.apply_erasure_request($1) as until", [request]);
    // Practice A keeps records 5 years (set above); the last contact is registration today.
    expect(until.toISOString().slice(0, 10)).toBe(`${Number(istToday().slice(0, 4)) + 5}${istToday().slice(4)}`);

    const row = await client(c);
    expect(row).toMatchObject({ phone: null, email: null, emergency_contact_name: null, status: "archived", first_name: "Erasable" });
    expect(row.erasure_requested_at).not.toBeNull();
    const r = (await w.db.query<{ status: string; outcome: string }>("select status, outcome from kashcare.data_requests where id = $1", [request])).rows[0];
    expect(r.status).toBe("completed");
    expect(r.outcome).toMatch(/kept until/);

    expect(await errorOf(call(w.users.desk, "update kashcare.clients set phone = '+910000000999' where id = $1", [c]))).toBe("client_erasure_requested");
    expect(await errorOf(call(w.users.desk, "select kashcare.reactivate_client($1, 'Came back')", [c]))).toBe("client_erasure_requested");
    expect(await errorOf(call(w.users.adminA, "select kashcare.apply_erasure_request($1)", [request]))).toBe("request_not_open_erasure");

    const audit = await w.db.query<{ reason: string; changed_fields: string[] }>(
      "select reason, changed_fields from kashcare.audit_events where entity_type = 'clients' and entity_id = $1 and action = 'update' order by id desc limit 1", [c]);
    expect(audit.rows[0].reason).toMatch(/^Erasure request DR-/);
    expect(audit.rows[0].changed_fields).toContain("phone");
    expect(JSON.stringify(audit.rows)).not.toContain("910000000888");
  });

  it("nobody sets the erasure fields directly", async () => {
    const c = await newClient("Direct");
    expect(await errorOf(call(w.users.adminA, "update kashcare.clients set retain_until = current_date where id = $1", [c]))).toMatch(/permission denied|erasure functions/);
  });

  it("completes only after the retention period, then removes the identity", async () => {
    const c = await newClient("Expired");
    const request = await erasureFor(c);
    await call(w.users.adminA, "select kashcare.apply_erasure_request($1)", [request]);
    expect(await errorOf(call(w.users.adminA, "select kashcare.complete_erasure($1, 'Retention period over')", [c]))).toBe("retention_period_not_over");

    const holds = await rowsAs<{ client_id: string; due: boolean }>(w.db, w.users.adminA, "select client_id, due from kashcare.list_retention_holds($1)", [w.tenants.A]);
    expect(holds.find((h) => h.client_id === c)?.due).toBe(false);
    expect(await errorOf(call(w.users.desk, "select * from kashcare.list_retention_holds($1)", [w.tenants.A]))).toBe("forbidden");

    await asSystem("update kashcare.clients set retain_until = current_date - 1 where id = $1", [c]);
    expect(await errorOf(call(w.users.desk, "select kashcare.complete_erasure($1, 'Retention period over')", [c]))).toBe("not_found_or_forbidden");
    await call(w.users.adminA, "select kashcare.complete_erasure($1, 'Retention period over')", [c]);
    const row = await client(c);
    expect(row).toMatchObject({ first_name: "Erased", last_name: null, date_of_birth: null });
    expect(row.deleted_at).not.toBeNull();
    expect(row.erased_at).not.toBeNull();
    const listed = await rowsAs<{ id: string }>(w.db, w.users.desk, "select id from kashcare.list_clients($1)", [w.tenants.A]);
    expect(listed.map((l) => l.id)).not.toContain(c);
  });
});

describe("consent language and public privacy contact", () => {
  it("records the language the wording was shown in", async () => {
    const c = await newClient("Hindi");
    await call(w.users.desk,
      "insert into kashcare.consents (tenant_id, client_id, type, status, method, template_version, language) values ($1, $2, 'data_processing', 'granted', 'electronic', 'data_processing-v2', 'hi')",
      [w.tenants.A, c]);
    expect(await errorOf(call(w.users.desk,
      "insert into kashcare.consents (tenant_id, client_id, type, status, method, template_version, language) values ($1, $2, 'therapy', 'granted', 'electronic', 'therapy-v1', 'fr')",
      [w.tenants.A, c]))).toMatch(/check constraint/);
  });

  it("shows the grievance contact publicly only for practices with a live booking page", async () => {
    const slug = (await w.db.query<{ slug: string }>("select slug from kashcare.tenants where id = $1", [w.tenants.A])).rows[0].slug;
    const privacy = async () => (await asAnon(w.db, (tx) => tx.query<{ p: Record<string, unknown> | null }>("select kashcare_booking.privacy($1) as p", [slug]))).rows[0].p;
    expect(await privacy()).toBeNull();
    await call(w.users.adminA, "insert into kashcare.booking_pages (tenant_id, enabled) values ($1, true)", [w.tenants.A]);
    expect(await privacy()).toMatchObject({ officer: "Fictional Officer", email: "privacy@example.test", retention_years: 5 });
    expect(await errorOf(asAnon(w.db, (tx) => tx.query("select kashcare.list_data_requests($1)", [w.tenants.A])))).toMatch(/permission denied/);
  });

  it("keeps the app's own paths out of clinician booking slugs", async () => {
    expect(await errorOf(call(w.users.clin1, "insert into kashcare.booking_pages (tenant_id, clinician_id, slug) values ($1, $2, 'privacy')", [
      w.tenants.A, w.users.clin1.id]))).toMatch(/check constraint/);
  });
});
