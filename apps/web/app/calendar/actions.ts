"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/app/clients/actions";
import { allows } from "@/app/lib/permissions";
import { logError, logEvent, userMessage } from "@/app/lib/log";
import { addDays, istIso } from "@/app/lib/schedule";
import { getPractice, isAdmin, isClinician, isFrontOffice } from "@/app/lib/server/practice-data";
import { db } from "@/app/lib/server/tenancy";
import { issuesToFieldErrors } from "@/app/lib/validation/clients";
import {
  availabilitySchema,
  bookingPageSchema,
  cancelSchema,
  rescheduleSchema,
  scheduleSchema,
  timeOffSchema,
  waitlistSchema,
} from "@/app/lib/validation/scheduling";
import type { PracticeContext } from "@/app/lib/practice-types";

/**
 * Scheduling actions. Each checks the role here first; the database checks
 * again (and owns the rules that need data: clashes, care team, slots).
 */

const uuid = z.uuid();
const denied: FormState = { status: "error", message: "You don't have permission to do that." };
const invalid = (error: z.ZodError): FormState => ({ status: "error", message: "Please fix the highlighted fields.", fieldErrors: issuesToFieldErrors(error) });

function refresh() {
  revalidatePath("/calendar", "layout");
  revalidatePath("/dashboard");
  revalidatePath("/clients", "layout");
}

/** Clashes name the date and time, so say it plainly. */
function scheduleMessage(error: { message?: string }, fallback: string) {
  const message = error.message ?? "";
  const clash = /clinician_busy: (.+)$/.exec(message);
  if (clash) return `The clinician already has a session at ${clash[1]}. Choose another time.`;
  const requested = /slot_requested: (.+)$/.exec(message);
  if (requested) return `Someone requested ${requested[1]} online. Confirm or decline that request first.`;
  return userMessage(error, fallback);
}

const canBookFor = (practice: PracticeContext, clinicianId: string) =>
  isFrontOffice(practice) || (isClinician(practice) && clinicianId === practice.userId);

export async function scheduleSessionAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  if (!practice || !allows(practice.roles, "session", "create")) return denied;
  const parsed = scheduleSchema.safeParse({
    clinicianId: formData.get("clinicianId"),
    clientIds: formData.getAll("clientIds").filter(Boolean),
    kind: formData.get("kind") === "group" ? "group" : "individual",
    date: formData.get("date"),
    time: formData.get("time"),
    minutes: formData.get("minutes"),
    mode: formData.get("mode"),
    repeat: formData.get("repeat") ?? "none",
    count: formData.get("count") || 1,
    waitlistId: formData.get("waitlistId") || undefined,
  });
  if (!parsed.success) return invalid(parsed.error);
  const v = parsed.data;
  if (!canBookFor(practice, v.clinicianId)) return { status: "error", fieldErrors: { clinicianId: "You can only book sessions in your own calendar." } };

  const { data, error } = await (await db()).rpc("schedule_sessions", {
    p_tenant: practice.tenantId,
    p_clinician: v.clinicianId,
    p_starts_at: istIso(v.date, v.time),
    p_minutes: v.minutes,
    p_mode: v.mode,
    p_clients: v.clientIds,
    p_kind: v.kind,
    p_repeat: v.repeat,
    p_count: v.count,
    p_location: null,
    p_waitlist: v.waitlistId ?? null,
  });
  if (error) {
    logError("sessions.schedule_failed", error, { tenant_id: practice.tenantId });
    return { status: "error", message: scheduleMessage(error, "We couldn't book the session.") };
  }
  const count = Array.isArray(data) ? data.length : 1;
  logEvent("sessions.scheduled", { tenant_id: practice.tenantId, count, kind: v.kind, repeat: v.repeat });
  refresh();
  return { status: "ok", message: count > 1 ? `${count} sessions booked.` : "Session booked." };
}

export async function rescheduleSessionAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  const sessionId = uuid.safeParse(formData.get("sessionId"));
  if (!practice || !sessionId.success || !allows(practice.roles, "session", "update")) return denied;
  const parsed = rescheduleSchema.safeParse({
    date: formData.get("date"),
    time: formData.get("time"),
    minutes: formData.get("minutes"),
    reason: formData.get("reason") || undefined,
  });
  if (!parsed.success) return invalid(parsed.error);
  const { error } = await (await db()).rpc("reschedule_session", {
    p_session: sessionId.data,
    p_starts_at: istIso(parsed.data.date, parsed.data.time),
    p_minutes: parsed.data.minutes,
    p_reason: parsed.data.reason ?? null,
  });
  if (error) {
    logError("sessions.reschedule_failed", error, { session_id: sessionId.data });
    return { status: "error", message: scheduleMessage(error, "We couldn't move the session.") };
  }
  refresh();
  return { status: "ok", message: "Session moved." };
}

export async function cancelSessionAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  const sessionId = uuid.safeParse(formData.get("sessionId"));
  if (!practice || !sessionId.success || !allows(practice.roles, "session", "update")) return denied;
  const parsed = cancelSchema.safeParse({ reason: formData.get("reason") ?? "", following: formData.get("following") === "on" });
  if (!parsed.success) return invalid(parsed.error);
  const { data, error } = await (await db()).rpc("cancel_session", {
    p_session: sessionId.data,
    p_reason: parsed.data.reason,
    p_following: parsed.data.following,
  });
  if (error) {
    logError("sessions.cancel_failed", error, { session_id: sessionId.data });
    return { status: "error", message: scheduleMessage(error, "We couldn't cancel the session.") };
  }
  refresh();
  return { status: "ok", message: Number(data) > 1 ? `${data} sessions cancelled.` : "Session cancelled." };
}

export async function recordOutcomeAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  const sessionId = uuid.safeParse(formData.get("sessionId"));
  const outcome = z.enum(["completed", "no_show"]).safeParse(formData.get("outcome"));
  if (!practice || !sessionId.success || !outcome.success || !allows(practice.roles, "session", "update")) return denied;
  const { error } = await (await db()).rpc("record_session_outcome", { p_session: sessionId.data, p_status: outcome.data });
  if (error) {
    logError("sessions.outcome_failed", error, { session_id: sessionId.data });
    return { status: "error", message: scheduleMessage(error, "We couldn't update the session.") };
  }
  refresh();
  return { status: "ok", message: outcome.data === "completed" ? "Marked as completed." : "Marked as a no-show." };
}

/** Per-client attendance in a group session. */
export async function setAttendanceAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  const ids = z.object({ sessionId: uuid, clientId: uuid }).safeParse({ sessionId: formData.get("sessionId"), clientId: formData.get("clientId") });
  const attendance = z.enum(["attended", "no_show"]).safeParse(formData.get("attendance"));
  if (!practice || !ids.success || !attendance.success || !allows(practice.roles, "session", "update")) return denied;
  const { data, error } = await (await db())
    .from("session_participants")
    .update({ attendance: attendance.data })
    .eq("tenant_id", practice.tenantId)
    .eq("session_id", ids.data.sessionId)
    .eq("client_id", ids.data.clientId)
    .neq("attendance", "cancelled")
    .select("id");
  if (error || !data?.length) {
    if (error) logError("sessions.attendance_failed", error, { session_id: ids.data.sessionId });
    return { status: "error", message: error ? userMessage(error) : "You don't have permission to do that." };
  }
  refresh();
  return { status: "ok", message: "Attendance saved." };
}

// ---------------------------------------------------------------------------
// Booking requests
// ---------------------------------------------------------------------------
export async function confirmRequestAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  const requestId = uuid.safeParse(formData.get("requestId"));
  if (!practice || !requestId.success || !allows(practice.roles, "session", "create")) return denied;
  const clientValue = String(formData.get("clientId") ?? "new");
  const clientId = clientValue === "new" ? null : uuid.safeParse(clientValue).data;
  if (clientId === undefined) return { status: "error", fieldErrors: { clientId: "Choose a client, or register a new one." } };

  const { error } = await (await db()).rpc("confirm_booking_request", { p_request: requestId.data, p_client: clientId });
  if (error) {
    logError("booking.confirm_failed", error, { request_id: requestId.data });
    return { status: "error", message: scheduleMessage(error, "We couldn't confirm the request.") };
  }
  logEvent("booking.confirmed", { tenant_id: practice.tenantId, new_client: clientId === null });
  refresh();
  return { status: "ok", message: clientId ? "Booked." : "Client registered and session booked." };
}

export async function declineRequestAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  const requestId = uuid.safeParse(formData.get("requestId"));
  if (!practice || !requestId.success || !allows(practice.roles, "session", "create")) return denied;
  const reason = String(formData.get("reason") ?? "").trim();
  if (reason.length < 3) return { status: "error", fieldErrors: { reason: "Please give a reason." } };
  const { error } = await (await db()).rpc("decline_booking_request", { p_request: requestId.data, p_reason: reason });
  if (error) {
    logError("booking.decline_failed", error, { request_id: requestId.data });
    return { status: "error", message: userMessage(error, "We couldn't decline the request.") };
  }
  refresh();
  return { status: "ok", message: "Request declined. Let the person know." };
}

// ---------------------------------------------------------------------------
// Waitlist
// ---------------------------------------------------------------------------
export async function addWaitlistAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  if (!practice || !allows(practice.roles, "session", "create")) return denied;
  const parsed = waitlistSchema.safeParse({
    clientId: formData.get("clientId"),
    clinicianId: formData.get("clinicianId") || undefined,
    preferredDays: formData.getAll("preferredDays"),
    preferredTimes: formData.get("preferredTimes") ?? "any",
    mode: formData.get("mode") || undefined,
    note: formData.get("note") || undefined,
  });
  if (!parsed.success) return invalid(parsed.error);
  const v = parsed.data;
  const { error } = await (await db()).from("waitlist_entries").insert({
    tenant_id: practice.tenantId,
    client_id: v.clientId,
    clinician_id: v.clinicianId ?? null,
    preferred_days: v.preferredDays,
    preferred_times: v.preferredTimes,
    mode: v.mode ?? null,
    note: v.note ?? null,
  });
  if (error) {
    logError("waitlist.add_failed", error, { tenant_id: practice.tenantId });
    return { status: "error", message: userMessage(error, "We couldn't add the client to the waitlist.") };
  }
  refresh();
  return { status: "ok", message: "Added to the waitlist." };
}

export async function updateWaitlistAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  const entryId = uuid.safeParse(formData.get("entryId"));
  const status = z.enum(["offered", "waiting", "removed"]).safeParse(formData.get("status"));
  if (!practice || !entryId.success || !status.success || !allows(practice.roles, "session", "update")) return denied;
  const reason = String(formData.get("reason") ?? "").trim();
  if (status.data === "removed" && reason.length < 3) return { status: "error", fieldErrors: { reason: "Please give a reason." } };

  const now = new Date().toISOString();
  const patch =
    status.data === "removed"
      ? { status: "removed", closed_at: now, close_reason: reason }
      : status.data === "offered"
        ? { status: "offered", offered_at: now }
        : { status: "waiting", offered_at: null };
  const { data, error } = await (await db())
    .from("waitlist_entries")
    .update(patch)
    .eq("tenant_id", practice.tenantId)
    .eq("id", entryId.data)
    .in("status", ["waiting", "offered"])
    .select("id");
  if (error || !data?.length) {
    if (error) logError("waitlist.update_failed", error, { entry_id: entryId.data });
    return { status: "error", message: error ? userMessage(error) : "This entry has already been closed. Refresh to see the latest." };
  }
  refresh();
  return { status: "ok", message: status.data === "removed" ? "Removed from the waitlist." : status.data === "offered" ? "Marked as offered." : "Back to waiting." };
}

// ---------------------------------------------------------------------------
// Availability, time off and booking pages
// ---------------------------------------------------------------------------
export async function saveAvailabilityAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  const clinicianId = uuid.safeParse(formData.get("clinicianId"));
  if (!practice || !clinicianId.success || !canBookFor(practice, clinicianId.data)) return denied;
  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("rules") ?? "[]"));
  } catch {
    return { status: "error", message: "Please check the working hours." };
  }
  const parsed = availabilitySchema.safeParse(raw);
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Please check the working hours." };
  const { error } = await (await db()).rpc("set_availability", { p_tenant: practice.tenantId, p_clinician: clinicianId.data, p_rules: parsed.data });
  if (error) {
    logError("availability.save_failed", error, { tenant_id: practice.tenantId });
    return { status: "error", message: userMessage(error, "We couldn't save the working hours.") };
  }
  refresh();
  return { status: "ok", message: "Working hours saved." };
}

export async function addTimeOffAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  const clinicianId = uuid.safeParse(formData.get("clinicianId"));
  if (!practice || !clinicianId.success || !canBookFor(practice, clinicianId.data)) return denied;
  const parsed = timeOffSchema.safeParse({ from: formData.get("from"), to: formData.get("to"), label: formData.get("label") || undefined });
  if (!parsed.success) return invalid(parsed.error);
  const { error } = await (await db()).from("time_off").insert({
    tenant_id: practice.tenantId,
    clinician_id: clinicianId.data,
    starts_at: istIso(parsed.data.from, "00:00"),
    ends_at: istIso(addDays(parsed.data.to, 1), "00:00"),
    label: parsed.data.label ?? null,
  });
  if (error) {
    logError("time_off.add_failed", error, { tenant_id: practice.tenantId });
    return { status: "error", message: userMessage(error, "We couldn't add the time off.") };
  }
  refresh();
  return { status: "ok", message: "Time off added. Online booking won't offer those days." };
}

export async function removeTimeOffAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  const id = uuid.safeParse(formData.get("timeOffId"));
  if (!practice || !id.success) return denied;
  const { error } = await (await db()).rpc("remove_time_off", { p_id: id.data });
  if (error) {
    logError("time_off.remove_failed", error, { time_off_id: id.data });
    return { status: "error", message: userMessage(error, "We couldn't remove the time off.") };
  }
  refresh();
  return { status: "ok", message: "Time off removed." };
}

export async function saveBookingPageAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  const scope = formData.get("scope") === "practice" ? "practice" : "clinician";
  const clinicianId = scope === "clinician" ? uuid.safeParse(formData.get("clinicianId")) : null;
  if (!practice) return denied;
  if (scope === "practice" ? !isAdmin(practice) : !clinicianId?.success || !(isAdmin(practice) || (isClinician(practice) && clinicianId.data === practice.userId))) {
    return denied;
  }
  const parsed = bookingPageSchema.safeParse({
    enabled: formData.get("enabled") === "on",
    slug: scope === "clinician" ? String(formData.get("slug") ?? "") : undefined,
    intro: String(formData.get("intro") ?? ""),
    sessionMinutes: formData.get("sessionMinutes") ?? 50,
    bufferMinutes: formData.get("bufferMinutes") ?? 10,
    modes: formData.getAll("modes"),
    minNoticeHours: formData.get("minNoticeHours") ?? 12,
    maxDaysAhead: formData.get("maxDaysAhead") ?? 30,
  });
  if (!parsed.success) return invalid(parsed.error);
  const v = parsed.data;
  const row = {
    enabled: v.enabled,
    intro: v.intro || null,
    session_minutes: v.sessionMinutes,
    buffer_minutes: v.bufferMinutes,
    modes: v.modes,
    min_notice_hours: v.minNoticeHours,
    max_days_ahead: v.maxDaysAhead,
    ...(scope === "clinician" ? { slug: v.slug } : {}),
  };
  const client = await db();
  const existing = uuid.safeParse(formData.get("pageId"));
  const { error } = existing.success
    ? await client.from("booking_pages").update(row).eq("tenant_id", practice.tenantId).eq("id", existing.data)
    : await client.from("booking_pages").insert({ ...row, tenant_id: practice.tenantId, clinician_id: clinicianId?.data ?? null });
  if (error) {
    logError("booking_page.save_failed", error, { tenant_id: practice.tenantId, scope });
    if (/booking_pages_slug/.test(error.message ?? "")) return { status: "error", fieldErrors: { slug: "Someone else in your practice already uses this link." } };
    return { status: "error", message: userMessage(error, "We couldn't save the booking page.") };
  }
  refresh();
  return { status: "ok", message: v.enabled ? "Booking page saved and live." : "Booking page saved (turned off)." };
}
