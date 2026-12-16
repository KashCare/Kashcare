import "server-only";

import type {
  AttendanceStatus,
  AvailabilityPageData,
  AvailabilityRule,
  BookingPageSettings,
  BookingRequest,
  CalendarPageData,
  CalendarSession,
  CalendarView,
  Clinician,
  ClientOption,
  PracticeContext,
  SessionMode,
  TimeOff,
  WaitlistEntry,
} from "@/app/lib/practice-types";
import { addDays, at, daysFrom, istIso, weekStart } from "@/app/lib/schedule";
import { DataError, isAdmin, isClinician, isFrontOffice, listClients, listClinicians } from "./practice-data";
import { db } from "./tenancy";

/**
 * Reads for the scheduling screens. Runs as the signed-in user: RLS and the
 * list_calendar function decide what each role sees. No clinical content.
 */

type Result<T> = { data: T | null; error: { code?: string; message?: string } | null };
function unwrap<T>(result: Result<T>): T {
  if (result.error) throw new DataError(result.error.code ?? "db_error");
  return result.data as T;
}

const toModes = (value: unknown): SessionMode[] =>
  (Array.isArray(value) ? value : String(value ?? "").replace(/[{}]/g, "").split(",")).filter((m): m is SessionMode =>
    m === "in_person" || m === "video" || m === "phone"
  );

function mapSession(r: Record<string, unknown>): CalendarSession {
  const participants = (Array.isArray(r.participants) ? r.participants : []) as Record<string, unknown>[];
  return {
    id: r.session_id as string,
    startsAt: r.starts_at as string,
    endsAt: r.ends_at as string,
    kind: r.kind as CalendarSession["kind"],
    mode: r.mode as SessionMode,
    status: r.status as CalendarSession["status"],
    clinicianId: r.clinician_id as string,
    clinicianName: (r.clinician_name as string) ?? null,
    seriesId: (r.series_id as string) ?? null,
    locationName: (r.location_name as string) ?? null,
    cancelReason: (r.cancel_reason as string) ?? null,
    participants: participants.map((p) => ({
      clientId: p.clientId as string,
      name: p.name as string,
      code: p.code as string,
      attendance: p.attendance as AttendanceStatus,
      episodeId: (p.episodeId as string) ?? null,
    })),
  };
}

function mapTimeOff(r: Record<string, unknown>): TimeOff {
  return { id: r.id as string, clinicianId: r.clinician_id as string, startsAt: r.starts_at as string, endsAt: r.ends_at as string, label: (r.label as string) ?? null };
}

async function clientOptions(practice: PracticeContext): Promise<ClientOption[]> {
  const clients = await listClients(practice, { status: "active" });
  return clients.map((c) => ({ id: c.id, name: c.name, code: c.code, clinicianId: c.clinicianId, phone: c.phone }));
}

export function bookableClinicians(practice: PracticeContext, clinicians: Clinician[]) {
  if (isFrontOffice(practice)) return clinicians;
  return clinicians.filter((c) => c.id === practice.userId && isClinician(practice));
}

export async function getCalendarPage(
  practice: PracticeContext,
  options: { view: CalendarView; date: string; clinician: string; today: string; now: string }
): Promise<CalendarPageData> {
  const days = options.view === "week" ? daysFrom(weekStart(options.date), 7) : [options.date];
  const from = days[0];
  const to = days[days.length - 1];
  const clinicianFilter = options.view === "team" ? "" : options.clinician;
  const client = await db();

  const [rows, timeOff, pending, clinicians, clients] = await Promise.all([
    client.rpc("list_calendar", { p_tenant: practice.tenantId, p_from: from, p_to: to, p_clinician: clinicianFilter || null }).then(unwrap),
    client
      .from("time_off")
      .select("id, clinician_id, starts_at, ends_at, label")
      .eq("tenant_id", practice.tenantId)
      .lt("starts_at", istIso(addDays(to, 1), "00:00"))
      .gt("ends_at", istIso(from, "00:00"))
      .then(unwrap),
    client
      .from("booking_requests")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", practice.tenantId)
      .eq("status", "pending")
      .gt("starts_at", options.now)
      .then((result) => (result.error ? 0 : (result.count ?? 0))),
    listClinicians(practice.tenantId),
    clientOptions(practice),
  ]);

  return {
    practice,
    view: options.view,
    date: options.date,
    days,
    clinicianFilter,
    sessions: ((rows ?? []) as Record<string, unknown>[]).map(mapSession),
    timeOff: ((timeOff ?? []) as Record<string, unknown>[]).map(mapTimeOff).filter((t) => !clinicianFilter || t.clinicianId === clinicianFilter),
    pendingRequests: pending,
    clinicians,
    clients,
    bookableClinicians: bookableClinicians(practice, clinicians),
    today: options.today,
  };
}

export async function listBookingRequests(practice: PracticeContext, now: string): Promise<{ pending: BookingRequest[]; recent: BookingRequest[] }> {
  const client = await db();
  const [rows, clinicians] = await Promise.all([
    client
      .from("booking_requests")
      .select("id, reference, clinician_id, starts_at, ends_at, mode, name, phone, email, for_whom, status, decline_reason, created_at")
      .eq("tenant_id", practice.tenantId)
      .or(`status.eq.pending,created_at.gt.${new Date(new Date(now).getTime() - 30 * 86_400_000).toISOString()}`)
      .order("starts_at", { ascending: true })
      .limit(200)
      .then(unwrap),
    listClinicians(practice.tenantId),
  ]);
  const names = new Map(clinicians.map((c) => [c.id, c.name]));
  const all = ((rows ?? []) as Record<string, unknown>[]).map(
    (r): BookingRequest => ({
      id: r.id as string,
      reference: r.reference as string,
      clinicianId: r.clinician_id as string,
      clinicianName: names.get(r.clinician_id as string) ?? null,
      startsAt: r.starts_at as string,
      endsAt: r.ends_at as string,
      mode: r.mode as SessionMode,
      name: r.name as string,
      phone: r.phone as string,
      email: (r.email as string) ?? null,
      forWhom: r.for_whom as BookingRequest["forWhom"],
      status: r.status as BookingRequest["status"],
      declineReason: (r.decline_reason as string) ?? null,
      createdAt: r.created_at as string,
    })
  );
  const live = (r: BookingRequest) => r.status === "pending" && at(r.startsAt) > at(now);
  return {
    pending: all.filter(live),
    recent: all.filter((r) => !live(r)).sort((a, b) => at(b.createdAt) - at(a.createdAt)).slice(0, 30),
  };
}

export async function listWaitlist(practice: PracticeContext): Promise<WaitlistEntry[]> {
  const [rows, clients, clinicians] = await Promise.all([
    (await db())
      .from("waitlist_entries")
      .select("id, client_id, clinician_id, preferred_days, preferred_times, mode, note, status, offered_at, created_at")
      .eq("tenant_id", practice.tenantId)
      .in("status", ["waiting", "offered"])
      .order("created_at", { ascending: true })
      .then(unwrap),
    listClients(practice, { status: null }),
    listClinicians(practice.tenantId),
  ]);
  const clientById = new Map(clients.map((c) => [c.id, c]));
  const names = new Map(clinicians.map((c) => [c.id, c.name]));
  return ((rows ?? []) as Record<string, unknown>[]).flatMap((r): WaitlistEntry[] => {
    const c = clientById.get(r.client_id as string);
    if (!c) return [];
    const days = Array.isArray(r.preferred_days) ? r.preferred_days : String(r.preferred_days ?? "").replace(/[{}]/g, "").split(",");
    return [
      {
        id: r.id as string,
        clientId: c.id,
        clientName: c.name,
        clientCode: c.code,
        clinicianId: (r.clinician_id as string) ?? null,
        clinicianName: names.get(r.clinician_id as string) ?? null,
        preferredDays: days.map(Number).filter((d) => d >= 1 && d <= 7),
        preferredTimes: r.preferred_times as WaitlistEntry["preferredTimes"],
        mode: (r.mode as SessionMode) ?? null,
        note: (r.note as string) ?? null,
        status: r.status as WaitlistEntry["status"],
        offeredAt: (r.offered_at as string) ?? null,
        createdAt: r.created_at as string,
      },
    ];
  });
}

export { clientOptions };

export const slugify = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/^(dr|mr|ms|mrs)-/, "")
    .slice(0, 60)
    .replace(/-+$/, "") || "clinician";

function mapPage(r: Record<string, unknown> | null, defaults: { clinicianId: string | null; slug: string }): BookingPageSettings {
  return {
    id: (r?.id as string) ?? null,
    clinicianId: defaults.clinicianId,
    slug: (r?.slug as string) ?? defaults.slug,
    enabled: Boolean(r?.enabled),
    intro: (r?.intro as string) ?? "",
    sessionMinutes: (r?.session_minutes as number) ?? 50,
    bufferMinutes: (r?.buffer_minutes as number) ?? 10,
    modes: r ? toModes(r.modes) : ["in_person", "video"],
    minNoticeHours: (r?.min_notice_hours as number) ?? 12,
    maxDaysAhead: (r?.max_days_ahead as number) ?? 30,
  };
}

export async function getAvailabilityPage(practice: PracticeContext, requested: string, now: string): Promise<AvailabilityPageData | null> {
  const clinicians = await listClinicians(practice.tenantId);
  const canChooseClinician = isFrontOffice(practice);
  const clinician =
    (canChooseClinician && clinicians.find((c) => c.id === requested)) ||
    clinicians.find((c) => c.id === practice.userId && isClinician(practice)) ||
    (canChooseClinician ? clinicians[0] : undefined);
  if (!clinician) return null;

  const client = await db();
  const [rules, timeOff, pages, tenant] = await Promise.all([
    client
      .from("availability_rules")
      .select("weekday, start_time, end_time, modes")
      .eq("tenant_id", practice.tenantId)
      .eq("clinician_id", clinician.id)
      .order("weekday")
      .order("start_time")
      .then(unwrap),
    client
      .from("time_off")
      .select("id, clinician_id, starts_at, ends_at, label")
      .eq("tenant_id", practice.tenantId)
      .eq("clinician_id", clinician.id)
      .gt("ends_at", now)
      .order("starts_at")
      .then(unwrap),
    client
      .from("booking_pages")
      .select("id, clinician_id, slug, enabled, intro, session_minutes, buffer_minutes, modes, min_notice_hours, max_days_ahead")
      .eq("tenant_id", practice.tenantId)
      .or(`clinician_id.eq.${clinician.id},clinician_id.is.null`)
      .then(unwrap),
    client.from("tenants").select("slug").eq("id", practice.tenantId).single<{ slug: string }>().then(unwrap),
  ]);

  const pageRows = (pages ?? []) as Record<string, unknown>[];
  const mine = pageRows.find((p) => p.clinician_id === clinician.id) ?? null;
  const practiceRow = pageRows.find((p) => p.clinician_id === null) ?? null;
  return {
    practice,
    clinician,
    clinicians,
    canChooseClinician,
    rules: ((rules ?? []) as Record<string, unknown>[]).map(
      (r): AvailabilityRule => ({
        weekday: r.weekday as number,
        start: String(r.start_time).slice(0, 5),
        end: String(r.end_time).slice(0, 5),
        modes: toModes(r.modes),
      })
    ),
    timeOff: ((timeOff ?? []) as Record<string, unknown>[]).map(mapTimeOff),
    page: mapPage(mine, { clinicianId: clinician.id, slug: slugify(clinician.name) }),
    practicePage: isAdmin(practice) ? mapPage(practiceRow, { clinicianId: null, slug: "" }) : null,
    practiceSlug: tenant?.slug ?? "",
  };
}
