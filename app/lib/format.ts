/** Display helpers. Everything is shown in India time (Asia/Kolkata). */

const TZ = "Asia/Kolkata";

const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: TZ });
const shortDateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: TZ });
const timeFmt = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: TZ });
const weekdayFmt = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: TZ });

/** A date-only value ("2026-12-11") is a calendar date; show it without shifting zones. */
function toDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00+05:30`) : new Date(value);
}

export const formatDate = (value: string | null | undefined) => (value ? dateFmt.format(toDate(value)) : "—");
export const formatShortDate = (value: string | null | undefined) => (value ? shortDateFmt.format(toDate(value)) : "—");
export const formatTime = (value: string) => timeFmt.format(new Date(value)).replace(" ", " ");
export const formatDay = (value: string) => weekdayFmt.format(toDate(value));

export function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  return `${formatShortDate(value)}, ${formatTime(value)}`;
}

export function rupeesFromPaise(paise: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: paise % 100 === 0 ? 0 : 2 }).format(paise / 100);
}

export function initialsOf(name: string | null | undefined) {
  return (
    (name ?? "")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "?"
  );
}

export function ageFrom(dateOfBirth: string | null, today: string) {
  if (!dateOfBirth) return null;
  const [by, bm, bd] = dateOfBirth.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** Today's date in India as YYYY-MM-DD (safe in client components). */
export const indiaDate = (now: Date = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(now);

/** "just now", "3 min ago", or a time, for save indicators. */
export function savedAgo(iso: string, now: Date = new Date()) {
  const minutes = Math.round((now.getTime() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  return `at ${formatTime(iso)}`;
}
