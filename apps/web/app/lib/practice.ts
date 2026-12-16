'use client';

// Practice data for the demo: seed records merged with what the user saved in
// the demo store. Every screen reads through these hooks so they stay in sync.
import { useMemo } from "react";
import {
  sampleAssignments,
  sampleGoals,
  sampleInvoices,
  sampleNotes,
  sampleSessions,
  type Invoice,
  type Session,
  type SoapNote,
} from "./demo-data";
import {
  selectAssignments,
  selectBookings,
  selectGoals,
  selectNotes,
  selectPaidInvoices,
  selectSessionStatus,
  selectTimeOff,
  useDemoStore,
} from "./demo-store";

/* ---------- Date helpers (local dates as YYYY-MM-DD, no current-time reads) ---------- */
export const toIso = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export const fromIso = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
};

export const addDays = (iso: string, days: number) => {
  const date = fromIso(iso);
  date.setDate(date.getDate() + days);
  return toIso(date);
};

/** Monday of the week containing `iso`. */
export const weekStartOf = (iso: string) => {
  const date = fromIso(iso);
  const offset = (date.getDay() + 6) % 7;
  return addDays(iso, -offset);
};

export const fmt = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-IN", options).format(fromIso(iso));

export const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/* ---------- Hooks ---------- */
export function useSessions(): Session[] {
  const bookings = useDemoStore(selectBookings);
  const overrides = useDemoStore(selectSessionStatus);
  return useMemo(
    () =>
      [...sampleSessions, ...bookings]
        .map((session) => (overrides[session.id] ? { ...session, status: overrides[session.id] } : session))
        .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)),
    [bookings, overrides],
  );
}

export function useNotes(): Record<string, SoapNote> {
  const saved = useDemoStore(selectNotes);
  return useMemo(() => ({ ...sampleNotes, ...saved }), [saved]);
}

export function useGoals(clientId: string) {
  const saved = useDemoStore(selectGoals);
  return saved[clientId] ?? sampleGoals[clientId] ?? [];
}

export function useInvoices(): Invoice[] {
  const paid = useDemoStore(selectPaidInvoices);
  return useMemo(
    () =>
      sampleInvoices.map((invoice) =>
        paid.includes(invoice.id) ? { ...invoice, status: "paid" as const, method: invoice.method ?? "UPI" } : invoice,
      ),
    [paid],
  );
}

export function useAssignments() {
  const saved = useDemoStore(selectAssignments);
  return useMemo(() => [...saved, ...sampleAssignments], [saved]);
}

export function useTimeOff() {
  return useDemoStore(selectTimeOff);
}

export const sessionStatusTone = {
  scheduled: "primary",
  completed: "success",
  cancelled: "neutral",
  "no-show": "warning",
} as const;

export const sessionStatusLabel: Record<Session["status"], string> = {
  scheduled: "Scheduled",
  completed: "Completed",
  cancelled: "Cancelled",
  "no-show": "No-show",
};
