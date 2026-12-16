/**
 * Calendar maths in India time. Dates are "YYYY-MM-DD" strings for a day in
 * Asia/Kolkata (which has no daylight saving: always UTC+05:30), times are
 * "HH:MM". Safe in server and client components.
 */

const OFFSET_MS = 5.5 * 3600_000;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const utcNoon = (date: string) => new Date(`${date}T12:00:00Z`);
const toDate = (d: Date) => d.toISOString().slice(0, 10);

export function addDays(date: string, days: number) {
  const d = utcNoon(date);
  d.setUTCDate(d.getUTCDate() + days);
  return toDate(d);
}

/** ISO weekday, 1 = Monday … 7 = Sunday. */
export const isoWeekday = (date: string) => ((utcNoon(date).getUTCDay() + 6) % 7) + 1;

/** The Monday of the week containing `date`. */
export const weekStart = (date: string) => addDays(date, 1 - isoWeekday(date));

export const daysFrom = (start: string, count: number) => Array.from({ length: count }, (_, i) => addDays(start, i));

/** "2026-12-14" + "09:30" → "2026-12-14T09:30:00+05:30". */
export const istIso = (date: string, time: string) => `${date}T${time}:00+05:30`;

/** The India date of an instant. */
export const istDateOf = (iso: string) => toDate(new Date(new Date(iso).getTime() + OFFSET_MS));

/** The India wall-clock time of an instant, "HH:MM". */
export const istTimeOf = (iso: string) => new Date(new Date(iso).getTime() + OFFSET_MS).toISOString().slice(11, 16);

/** Minutes since India midnight. */
export function istMinutes(iso: string) {
  const [h, m] = istTimeOf(iso).split(":").map(Number);
  return h * 60 + m;
}

export const minutesBetween = (from: string, to: string) => Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60000);

export const toMinutes = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
};

/** 570 → "9:30 am" */
export function clockLabel(minutes: number) {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  const suffix = h < 12 ? "am" : "pm";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${hour} ${suffix}` : `${hour}:${String(m).padStart(2, "0")} ${suffix}`;
}

/** Clamp a "YYYY-MM-DD" query value to a valid date, or fall back. */
export const readDate = (value: string | undefined | null, fallback: string) => (value && DATE_RE.test(value) && !Number.isNaN(utcNoon(value).getTime()) ? value : fallback);

/**
 * Milliseconds for an instant. Always compare instants with this, never as
 * strings: the database returns "+00:00" offsets and the app writes "+05:30".
 */
export const at = (iso: string) => Date.parse(iso);
