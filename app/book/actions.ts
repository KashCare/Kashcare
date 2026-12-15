"use server";

import { bookingRequestSchema } from "@/app/lib/validation/scheduling";
import { logError, logEvent } from "@/app/lib/log";
import { bookingApi } from "@/app/lib/server/booking";
import { TENANCY_ENABLED } from "@/app/lib/server/tenancy";

/**
 * Public booking. No sign-in. The database function re-checks the slot,
 * limits requests per phone number and per practice, and holds the slot.
 * Errors are returned as keys into the booking translations.
 */

export type BookingFormState =
  | { status: "idle" }
  | { status: "error"; error: string; fieldErrors?: Record<string, string> }
  | { status: "ok"; reference: string };

const KNOWN = ["slot_unavailable", "too_many_requests", "agreement_required"] as const;

export async function requestBookingAction(_previous: BookingFormState, formData: FormData): Promise<BookingFormState> {
  if (!TENANCY_ENABLED) return { status: "error", error: "generic" };
  // A field people can't see; bots fill it in.
  if (String(formData.get("website") ?? "") !== "") return { status: "error", error: "generic" };

  const practice = String(formData.get("practice") ?? "").slice(0, 60);
  const clinician = String(formData.get("clinician") ?? "").slice(0, 60);
  const parsed = bookingRequestSchema.safeParse({
    slot: formData.get("slot"),
    mode: formData.get("mode"),
    name: formData.get("name") ?? "",
    phone: formData.get("phone") ?? "",
    email: formData.get("email") ?? "",
    forWhom: formData.get("forWhom"),
    agree: formData.get("agree") === "on",
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "form");
      fieldErrors[key] ??= issue.message;
    }
    return { status: "error", error: fieldErrors.slot ? "slot" : "form", fieldErrors };
  }
  const v = parsed.data;
  const { data, error } = await (await bookingApi()).rpc("request", {
    p_practice: practice,
    p_clinician: clinician,
    p_starts_at: v.slot,
    p_mode: v.mode,
    p_name: v.name,
    p_phone: v.phone,
    p_email: v.email,
    p_for_whom: v.forWhom,
    p_agree: v.agree,
  });
  if (error) {
    const known = KNOWN.find((code) => (error.message ?? "").includes(code));
    if (!known) logError("booking.request_failed", error);
    return { status: "error", error: known === "agreement_required" ? "agree" : (known ?? "generic") };
  }
  logEvent("booking.requested", { mode: v.mode });
  return { status: "ok", reference: String(data) };
}

export type CancelFormState = { status: "idle" | "ok" | "not_found" | "error" };

export async function cancelBookingAction(_previous: CancelFormState, formData: FormData): Promise<CancelFormState> {
  if (!TENANCY_ENABLED) return { status: "error" };
  const reference = String(formData.get("reference") ?? "").trim().toUpperCase().slice(0, 12);
  const phone = String(formData.get("phone") ?? "").slice(0, 25);
  if (!/^BK-[0-9A-Z]{6}$/.test(reference)) return { status: "not_found" };
  const { data, error } = await (await bookingApi()).rpc("cancel", { p_reference: reference, p_phone: phone });
  if (error) {
    logError("booking.cancel_failed", error);
    return { status: "error" };
  }
  return { status: data ? "ok" : "not_found" };
}
