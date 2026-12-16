/**
 * Step 5: scheduling (individual, recurring, group; reschedule, cancel,
 * no-show; waitlist; availability) and public booking.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { asAnon, asUser, errorOf, rowsAs, type TestUser } from "./harness";
import { buildWorld, type World } from "./fixtures";

let w: World;
let practiceSlug: string;
beforeAll(async () => {
  w = await buildWorld();
  practiceSlug = (await w.db.query<{ slug: string }>("select slug from kashcare.tenants where id = $1", [w.tenants.A])).rows[0].slug;
});

const call = (user: TestUser, sql: string, params: unknown[] = []) => asUser(w.db, user, (tx) => tx.query(sql, params));
const anon = <R>(sql: string, params: unknown[] = []) => asAnon(w.db, async (tx) => (await tx.query<R>(sql, params)).rows);

/** An India wall-clock time `days` from today, as an ISO string. */
function ist(days: number, time: string) {
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return `${d.toISOString().slice(0, 10)}T${time}:00+05:30`;
}
const istDay = (days: number) => ist(days, "00:00").slice(0, 10);

async function newClient(firstName: string, clinician = w.users.clin1) {
  const id = randomUUID();
  await call(w.users.desk, "insert into kashcare.clients (id, tenant_id, first_name, primary_clinician_id) values ($1, $2, $3, $4)", [
    id, w.tenants.A, firstName, clinician.id,
  ]);
  return id;
}

async function schedule(
  user: TestUser,
  opts: { clinician?: TestUser; startsAt: string; clients: string[]; kind?: string; repeat?: string; count?: number; minutes?: number; waitlist?: string | null }
) {
  const { rows } = await call(user,
    "select kashcare.schedule_sessions($1, $2, $3, $4, 'in_person', $5::uuid[], $6::kashcare.session_kind, $7, $8, null, $9) as id",
    [w.tenants.A, (opts.clinician ?? w.users.clin1).id, opts.startsAt, opts.minutes ?? 50, `{${opts.clients.join(",")}}`,
      opts.kind ?? "individual", opts.repeat ?? "none", opts.count ?? 1, opts.waitlist ?? null]);
  return (rows as { id: string }[]).map((r) => r.id);
}

const session = async (id: string) =>
  (await w.db.query<{ status: string; series_id: string | null; rescheduled_from: string | null; starts_at: Date }>(
    "select status, series_id, rescheduled_from, starts_at from kashcare.sessions where id = $1", [id])).rows[0];

describe("scheduling", () => {
  it("books a session and refuses a clash for the same clinician", async () => {
    const client = await newClient("Sched");
    const [id] = await schedule(w.users.desk, { startsAt: ist(40, "09:00"), clients: [client] });
    expect((await session(id)).status).toBe("scheduled");
    const other = await newClient("Clash");
    expect(await errorOf(schedule(w.users.desk, { startsAt: ist(40, "09:30"), clients: [other] }))).toMatch(/clinician_busy/);
    // a different clinician at the same time is fine
    expect(await schedule(w.users.desk, { clinician: w.users.clin2, startsAt: ist(40, "09:30"), clients: [other] })).toHaveLength(1);
  });

  it("books a weekly series all or nothing, naming the clashing date", async () => {
    const client = await newClient("Series");
    const ids = await schedule(w.users.desk, { startsAt: ist(41, "15:00"), clients: [client], repeat: "weekly", count: 3 });
    expect(ids).toHaveLength(3);
    const rows = await Promise.all(ids.map(session));
    expect(new Set(rows.map((r) => r.series_id)).size).toBe(1);
    expect(rows[1].starts_at.getTime() - rows[0].starts_at.getTime()).toBe(7 * 86_400_000);

    const before = (await w.db.query<{ n: number }>("select count(*)::int as n from kashcare.sessions")).rows[0].n;
    const other = await newClient("SeriesClash");
    const error = await errorOf(schedule(w.users.desk, { startsAt: ist(34, "15:00"), clients: [other], repeat: "weekly", count: 3 }));
    expect(error).toMatch(/clinician_busy: \d{2} \w{3} \d{4} 15:00/);
    expect((await w.db.query<{ n: number }>("select count(*)::int as n from kashcare.sessions")).rows[0].n).toBe(before);
  });

  it("runs group sessions with several clients, and keeps individual sessions to one", async () => {
    const a = await newClient("GroupA");
    const b = await newClient("GroupB");
    const [group] = await schedule(w.users.desk, { startsAt: ist(42, "17:00"), clients: [a, b], kind: "group" });
    const { rows } = await w.db.query("select 1 from kashcare.session_participants where session_id = $1", [group]);
    expect(rows).toHaveLength(2);
    expect(await errorOf(schedule(w.users.desk, { startsAt: ist(43, "17:00"), clients: [a, b] }))).toMatch(/group_size/);
    expect(await errorOf(schedule(w.users.desk, { startsAt: ist(43, "17:00"), clients: [a], kind: "group" }))).toMatch(/group_size/);

    const [single] = await schedule(w.users.desk, { startsAt: ist(43, "18:00"), clients: [a] });
    expect(await errorOf(call(w.users.desk, "insert into kashcare.session_participants (tenant_id, session_id, client_id) values ($1, $2, $3)", [
      w.tenants.A, single, b,
    ]))).toMatch(/individual_session_has_client/);
  });

  it("lets clinicians book only their own calendar; the front office books anyone's", async () => {
    const client = await newClient("Mine");
    expect(await errorOf(schedule(w.users.clin2, { clinician: w.users.clin1, startsAt: ist(44, "09:00"), clients: [client] }))).toMatch(/forbidden/);
    expect(await schedule(w.users.clin1, { startsAt: ist(44, "09:00"), clients: [client] })).toHaveLength(1);
    // clinician 2 isn't on this client's care team
    expect(await errorOf(schedule(w.users.clin2, { clinician: w.users.clin2, startsAt: ist(44, "10:00"), clients: [client] }))).toMatch(/not_found/);
  });

  it("attaches the client's open episode", async () => {
    const [id] = await schedule(w.users.desk, { startsAt: ist(45, "09:00"), clients: [w.ids.clientA] });
    const { rows } = await w.db.query<{ episode_id: string }>("select episode_id from kashcare.session_participants where session_id = $1", [id]);
    expect(rows[0].episode_id).toBe(w.ids.episodeA);
  });
});

describe("rescheduling, cancelling and outcomes", () => {
  it("reschedules by keeping the old session and linking a new one", async () => {
    const client = await newClient("Move");
    const [id] = await schedule(w.users.desk, { startsAt: ist(46, "09:00"), clients: [client] });
    // moving by 30 minutes overlaps the old slot, which no longer counts
    const { rows } = await call(w.users.clin1, "select kashcare.reschedule_session($1, $2, null, 'Client asked') as id", [id, ist(46, "09:30")]);
    const moved = (rows[0] as { id: string }).id;
    expect((await session(id)).status).toBe("rescheduled");
    expect(await session(moved)).toMatchObject({ status: "scheduled", rescheduled_from: id });
    const { rows: people } = await w.db.query("select client_id from kashcare.session_participants where session_id = $1", [moved]);
    expect(people).toEqual([{ client_id: client }]);
    expect(await errorOf(call(w.users.desk, "select kashcare.reschedule_session($1, $2)", [id, ist(47, "09:00")]))).toMatch(/session_not_scheduled/);
  });

  it("won't reschedule a session that already has a note", async () => {
    expect(await errorOf(call(w.users.desk, "select kashcare.reschedule_session($1, $2)", [w.ids.sessionA, ist(48, "09:00")]))).toMatch(/session_has_notes/);
  });

  it("cancels one session, or the rest of a series, with a reason", async () => {
    const client = await newClient("Cancel");
    const ids = await schedule(w.users.desk, { startsAt: ist(50, "12:00"), clients: [client], repeat: "fortnightly", count: 3 });
    expect(await errorOf(call(w.users.desk, "select kashcare.cancel_session($1, '')", [ids[1]]))).toMatch(/reason_required/);
    const { rows } = await call(w.users.desk, "select kashcare.cancel_session($1, 'Clinician on leave', true) as n", [ids[1]]);
    expect((rows[0] as { n: number }).n).toBe(2);
    expect((await Promise.all(ids.map(session))).map((s) => s.status)).toEqual(["scheduled", "cancelled", "cancelled"]);
    const { rows: att } = await w.db.query<{ attendance: string }>("select attendance from kashcare.session_participants where session_id = $1", [ids[2]]);
    expect(att[0].attendance).toBe("cancelled");
    const [audit] = (await w.db.query<{ reason: string }>(
      "select reason from kashcare.audit_events where entity_type = 'sessions' and entity_id = $1 and action = 'update' order by id desc limit 1", [ids[1]])).rows;
    expect(audit.reason).toBe("Clinician on leave");
  });

  it("records a no-show only once the session has started", async () => {
    const client = await newClient("NoShow");
    const [future] = await schedule(w.users.desk, { startsAt: ist(51, "09:00"), clients: [client] });
    expect(await errorOf(call(w.users.clin1, "select kashcare.record_session_outcome($1, 'no_show')", [future]))).toMatch(/session_in_future/);
    const [past] = await schedule(w.users.desk, { startsAt: ist(-3, "09:00"), clients: [client] });
    await call(w.users.clin1, "select kashcare.record_session_outcome($1, 'no_show')", [past]);
    expect((await session(past)).status).toBe("no_show");
    const { rows } = await w.db.query<{ attendance: string }>("select attendance from kashcare.session_participants where session_id = $1", [past]);
    expect(rows[0].attendance).toBe("no_show");
    expect(await errorOf(call(w.users.clin2, "select kashcare.record_session_outcome($1, 'completed')", [past]))).toMatch(/not_found/);
  });
});

describe("calendar", () => {
  it("shows the front office everything, and clinicians only their own and their care team's", async () => {
    const client = await newClient("Cal");
    await schedule(w.users.desk, { startsAt: ist(52, "09:00"), clients: [client] });
    const from = istDay(52);
    type Row = { clinician_id: string; participants: { name: string }[] };
    const desk = await rowsAs<Row>(w.db, w.users.desk, "select * from kashcare.list_calendar($1, $2, $2)", [w.tenants.A, from]);
    expect(desk.map((r) => r.participants[0].name)).toContain("Cal");
    const clin2 = await rowsAs<Row>(w.db, w.users.clin2, "select * from kashcare.list_calendar($1, $2, $2)", [w.tenants.A, from]);
    expect(clin2).toEqual([]);
    expect(await errorOf(rowsAs(w.db, w.users.desk, "select * from kashcare.list_calendar($1, $2, $3)", [w.tenants.A, istDay(0), istDay(60)]))).toMatch(/range_too_long/);
    expect(await errorOf(rowsAs(w.db, w.users.ownerB, "select * from kashcare.list_calendar($1, $2, $2)", [w.tenants.A, from]))).toMatch(/forbidden/);
  });
});

describe("waitlist", () => {
  it("keeps one open entry per client and closes it when a session is booked from it", async () => {
    const client = await newClient("Wait");
    const id = randomUUID();
    await call(w.users.desk, "insert into kashcare.waitlist_entries (id, tenant_id, client_id, preferred_days, preferred_times) values ($1, $2, $3, '{1,3}', 'morning')", [
      id, w.tenants.A, client,
    ]);
    expect(await errorOf(call(w.users.desk, "insert into kashcare.waitlist_entries (tenant_id, client_id) values ($1, $2)", [w.tenants.A, client])))
      .toMatch(/waitlist_one_open_per_client/);
    expect(await rowsAs(w.db, w.users.clin2, "select 1 from kashcare.waitlist_entries where id = $1", [id])).toEqual([]);

    const [booked] = await schedule(w.users.desk, { startsAt: ist(53, "09:00"), clients: [client], waitlist: id });
    const { rows } = await w.db.query("select status, session_id from kashcare.waitlist_entries where id = $1", [id]);
    expect(rows[0]).toEqual({ status: "booked", session_id: booked });
    expect(await errorOf(schedule(w.users.desk, { startsAt: ist(54, "09:00"), clients: [client], waitlist: id }))).toMatch(/waitlist_entry_closed/);
  });
});

describe("availability and public booking", () => {
  const clin2Slug = "clinician-two";
  type Slot = { starts_at: Date; ends_at: Date; modes: string[] };
  const slots = (day: number, days = 1) =>
    anon<Slot>("select * from kashcare_booking.slots($1, $2, $3, $4)", [practiceSlug, clin2Slug, istDay(day), days]);
  const request = (startsAt: string, phone = "+91 90000 11111", agree = true) =>
    anon<{ ref: string }>("select kashcare_booking.request($1, $2, $3, 'video', 'Fictional Booker', $4, null, 'self', $5) as ref", [
      practiceSlug, clin2Slug, startsAt, phone, agree,
    ]);

  beforeAll(async () => {
    const week = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, start: "09:00", end: "13:00", modes: ["in_person", "video"] }));
    await call(w.users.clin2, "select kashcare.set_availability($1, $2, $3)", [w.tenants.A, w.users.clin2.id, JSON.stringify(week)]);
    await call(w.users.clin2, "insert into kashcare.booking_pages (tenant_id, clinician_id, slug, enabled) values ($1, $2, $3, true)", [
      w.tenants.A, w.users.clin2.id, clin2Slug,
    ]);
    await call(w.users.adminA, "insert into kashcare.booking_pages (tenant_id, enabled, intro) values ($1, true, 'Fictional intro')", [w.tenants.A]);
  });

  it("validates availability and who may change it", async () => {
    const overlap = [{ weekday: 1, start: "09:00", end: "12:00" }, { weekday: 1, start: "11:00", end: "13:00" }];
    expect(await errorOf(call(w.users.clin2, "select kashcare.set_availability($1, $2, $3)", [w.tenants.A, w.users.clin2.id, JSON.stringify(overlap)])))
      .toMatch(/availability_overlap/);
    expect(await errorOf(call(w.users.clin1, "select kashcare.set_availability($1, $2, '[]')", [w.tenants.A, w.users.clin2.id]))).toMatch(/forbidden/);
    expect(await errorOf(call(w.users.clin1, "insert into kashcare.booking_pages (tenant_id, clinician_id, slug) values ($1, $2, 'not-mine')", [
      w.tenants.A, w.users.clin2.id,
    ]))).toMatch(/row-level security/);
  });

  it("shows the practice page and its clinicians to anyone, without internal ids", async () => {
    const [{ page }] = await anon<{ page: { practice: { name: string; listed: boolean }; clinicians: { slug: string; name: string }[] } }>(
      "select kashcare_booking.page($1) as page", [practiceSlug]);
    expect(page.practice).toMatchObject({ name: "Fictional Clinic A", listed: true });
    expect(page.clinicians).toEqual([expect.objectContaining({ slug: clin2Slug, name: "Test clinician" })]);
    expect(JSON.stringify(page)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    expect((await anon<{ page: unknown }>("select kashcare_booking.page('no-such-practice') as page"))[0].page).toBeNull();
  });

  it("offers slots from weekly hours, after the notice period, minus time off", async () => {
    const day = await slots(5);
    expect(day.map((s) => s.starts_at.toISOString())).toEqual(
      ["09:00", "10:00", "11:00", "12:00"].map((t) => new Date(ist(5, t)).toISOString()));
    expect(String(day[0].modes)).toMatch(/in_person.*video/); // PGlite returns enum arrays as text
    expect(await slots(0, 1).then((rows) => rows.every((s) => s.starts_at.getTime() > Date.now() + 12 * 3600_000))).toBe(true);
    expect(await slots(31)).toEqual([]); // beyond max_days_ahead

    await call(w.users.clin2, "insert into kashcare.time_off (tenant_id, clinician_id, starts_at, ends_at, label) values ($1, $2, $3, $4, 'Leave')", [
      w.tenants.A, w.users.clin2.id, ist(6, "00:00"), ist(7, "00:00"),
    ]);
    expect(await slots(6)).toEqual([]);
  });

  it("takes a request, holds the slot, and stops a second taker", async () => {
    expect(await errorOf(request(ist(8, "10:00"), "+919000011112", false))).toMatch(/agreement_required/);
    expect(await errorOf(request(ist(8, "10:05"), "+919000011112"))).toMatch(/slot_unavailable/);
    expect(await errorOf(request(ist(8, "10:00"), "call me"))).toMatch(/invalid_phone/);
    const [{ ref }] = await request(ist(8, "10:00"), "+919000011112");
    expect(ref).toMatch(/^BK-[0-9A-Z]{6}$/);
    expect((await slots(8)).map((s) => s.starts_at.toISOString())).not.toContain(new Date(ist(8, "10:00")).toISOString());
    expect(await errorOf(request(ist(8, "10:00"), "+919000011113"))).toMatch(/slot_unavailable/);
    // staff can't book over a pending request either
    const client = await newClient("OverRequest", w.users.clin2);
    expect(await errorOf(schedule(w.users.desk, { clinician: w.users.clin2, startsAt: ist(8, "10:15"), clients: [client] }))).toMatch(/slot_requested/);
  });

  it("limits open requests per phone number", async () => {
    await request(ist(9, "09:00"), "+919000022222");
    await request(ist(9, "10:00"), "+919000022222");
    expect(await errorOf(request(ist(9, "11:00"), "+91 90000 22222"))).toMatch(/too_many_requests/);
  });

  it("lets staff confirm (registering the client) or decline, and the person cancel", async () => {
    const [{ ref }] = await request(ist(10, "09:00"), "+919000033333");
    const [req] = await rowsAs<{ id: string; status: string }>(w.db, w.users.clin2, "select id, status from kashcare.booking_requests where reference = $1", [ref]);
    expect(req.status).toBe("pending");
    expect(await rowsAs(w.db, w.users.clin1, "select 1 from kashcare.booking_requests where reference = $1", [ref])).toEqual([]);

    const { rows } = await call(w.users.desk, "select kashcare.confirm_booking_request($1) as id", [req.id]);
    const sessionId = (rows[0] as { id: string }).id;
    const { rows: [client] } = await w.db.query<{ first_name: string; last_name: string; referral_source: string; primary_clinician_id: string }>(
      `select c.first_name, c.last_name, c.referral_source, c.primary_clinician_id
         from kashcare.session_participants p join kashcare.clients c on c.id = p.client_id where p.session_id = $1`, [sessionId]);
    expect(client).toEqual({ first_name: "Fictional", last_name: "Booker", referral_source: "Online booking", primary_clinician_id: w.users.clin2.id });
    expect(await errorOf(call(w.users.desk, "select kashcare.confirm_booking_request($1)", [req.id]))).toMatch(/request_not_pending/);

    const [{ ref: second }] = await request(ist(10, "10:00"), "+919000044444");
    const [{ id: secondId }] = await rowsAs<{ id: string }>(w.db, w.users.desk, "select id from kashcare.booking_requests where reference = $1", [second]);
    expect(await errorOf(call(w.users.desk, "select kashcare.decline_booking_request($1, '')", [secondId]))).toMatch(/reason_required/);
    await call(w.users.desk, "select kashcare.decline_booking_request($1, 'Clinician unavailable')", [secondId]);

    const [{ ref: third }] = await request(ist(10, "11:00"), "+919000055555");
    expect((await anon<{ ok: boolean }>("select kashcare_booking.cancel($1, '+919000099999') as ok", [third]))[0].ok).toBe(false);
    expect((await anon<{ ok: boolean }>("select kashcare_booking.cancel($1, '+91 90000 55555') as ok", [third]))[0].ok).toBe(true);
    expect((await slots(10)).map((s) => s.starts_at.toISOString())).toContain(new Date(ist(10, "11:00")).toISOString());
  });

  it("gives anon the five booking functions and nothing else", async () => {
    const { rows } = await w.db.query<{ fn: string }>(`
      select n.nspname || '.' || p.proname as fn
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('kashcare', 'kashcare_private', 'kashcare_booking') and has_function_privilege('anon', p.oid, 'execute')
       order by 1`);
    expect(rows.map((r) => r.fn)).toEqual(["kashcare_booking.cancel", "kashcare_booking.page", "kashcare_booking.privacy", "kashcare_booking.request", "kashcare_booking.slots"]);
    expect(await errorOf(anon("select * from kashcare.booking_requests"))).toMatch(/permission denied/);
    expect(await errorOf(anon("select kashcare.list_calendar($1, $2, $2)", [w.tenants.A, istDay(1)]))).toMatch(/permission denied/);
  });

  it("records public requests in the audit trail without an actor", async () => {
    const { rows } = await w.db.query<{ actor_id: string | null }>(
      "select actor_id from kashcare.audit_events where entity_type = 'booking_requests' and action = 'create' limit 1");
    expect(rows[0].actor_id).toBeNull();
  });
});
