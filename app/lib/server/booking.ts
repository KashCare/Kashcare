import "server-only";

import type { SessionMode } from "@/app/lib/practice-types";
import { createClient } from "@/src/lib/supabase/server";

/**
 * The public booking API (schema kashcare_booking). These are the only
 * database functions an anonymous visitor can call; they return no internal
 * ids and nothing about clients.
 */

export type PublicClinician = { slug: string; name: string; intro: string | null; minutes: number; modes: SessionMode[] };
export type PublicBookingPage = {
  practice: { slug: string; name: string; city: string | null; type: string; languages: string[]; intro: string | null; listed: boolean };
  clinicians: PublicClinician[];
};
export type PublicSlot = { startsAt: string; endsAt: string; modes: SessionMode[] };

export async function bookingApi() {
  return (await createClient()).schema("kashcare_booking");
}

export async function getPublicBookingPage(practice: string, clinician: string | null = null): Promise<PublicBookingPage | null> {
  const { data, error } = await (await bookingApi()).rpc("page", { p_practice: practice, p_clinician: clinician });
  if (error) throw error;
  return (data as PublicBookingPage | null) ?? null;
}

const toModes = (value: unknown): SessionMode[] =>
  (Array.isArray(value) ? value : String(value ?? "").replace(/[{}]/g, "").split(",")).filter((m): m is SessionMode =>
    m === "in_person" || m === "video" || m === "phone"
  );

export async function getPublicSlots(practice: string, clinician: string, from: string, days = 7): Promise<PublicSlot[]> {
  const { data, error } = await (await bookingApi()).rpc("slots", { p_practice: practice, p_clinician: clinician, p_from: from, p_days: days });
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    startsAt: new Date(r.starts_at as string).toISOString(),
    endsAt: new Date(r.ends_at as string).toISOString(),
    modes: toModes(r.modes),
  }));
}
