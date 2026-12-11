/**
 * The only logger the app should use around clinical data.
 *
 * It accepts an event name plus a small set of safe fields (ids, codes,
 * counts, durations) and drops everything else, so PHI, note text, diagnoses
 * and consent content cannot reach application logs by accident. Database
 * error messages are never logged: Postgres can echo row values in them.
 */

type SafeValue = string | number | boolean | null | undefined;
export type SafeFields = Record<string, SafeValue>;

// Keys allowed through: *_id, *Id, code, count, status, action, route, role(s), ms, tenant.
const SAFE_KEY = /^(?:[a-z]+_)*(?:id|code|count|status|action|route|roles?|ms|tenant|entity)$|^[a-z]+Id$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHORT_TOKEN = /^[A-Za-z0-9_.:-]{1,64}$/;

function sanitize(fields: SafeFields = {}): Record<string, SafeValue> {
  const out: Record<string, SafeValue> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (!SAFE_KEY.test(key)) continue;
    if (typeof value === "string") {
      // Only ids and short machine tokens; anything with spaces, @ or + is dropped.
      out[key] = UUID.test(value) || SHORT_TOKEN.test(value) ? value : "[redacted]";
    } else {
      out[key] = value;
    }
  }
  return out;
}

export function logEvent(event: string, fields?: SafeFields) {
  console.info(JSON.stringify({ level: "info", event, ...sanitize(fields) }));
}

/** Logs an error by its code only (Postgres SQLSTATE or JS error name). */
export function logError(event: string, error: unknown, fields?: SafeFields) {
  console.error(JSON.stringify({ level: "error", event, code: errorCode(error), ...sanitize(fields) }));
}

export function errorCode(error: unknown): string {
  if (error && typeof error === "object") {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string" && SHORT_TOKEN.test(code)) return code;
    const name = (error as { name?: unknown }).name;
    if (typeof name === "string" && SHORT_TOKEN.test(name)) return name;
  }
  return "unknown";
}

/**
 * Turns a database error into a message safe to show users. Known messages
 * raised by KashCare's own functions map to friendly text; anything else
 * becomes a generic message (raw Postgres text can contain values).
 */
const FRIENDLY: [RegExp, string][] = [
  [/not_authenticated/, "Your session has ended. Please sign in again."],
  [/mfa_required/, "Please complete two-step verification to continue."],
  [/forbidden|not_found_or_forbidden|row-level security|permission denied/, "You don't have permission to do that."],
  [/^not_found$/, "That record doesn't exist or you don't have access to it."],
  [/invitation_invalid/, "This invitation link is invalid, expired or meant for a different email address."],
  [/already_a_member/, "That person is already a member of this practice."],
  [/only an owner/, "Only an owner can grant the owner role."],
  [/role_not_available/, "That role isn't available yet."],
  [/campus_coordinator/, "Campus coordinators are only available for campus practices."],
  [/practice_limit_reached/, "You've reached the limit of practices you can create."],
  [/note_locked|note_already_signed/, "This note is signed and locked. Add an amendment instead."],
  [/reason_required/, "Please give a reason."],
];

export function userMessage(error: unknown, fallback = "Something went wrong. Please try again.") {
  const message = error && typeof error === "object" ? String((error as { message?: unknown }).message ?? "") : "";
  for (const [pattern, text] of FRIENDLY) if (pattern.test(message)) return text;
  return fallback;
}
