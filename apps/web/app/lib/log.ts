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
  [/client_erasure_requested/, "This client's record is restricted after an erasure request and can't be changed."],
  [/retention_period_not_over/, "The retention period hasn't ended yet, so the record can't be erased."],
  [/request_not_open_erasure|request_already_closed/, "This request has already been closed. Refresh to see the latest."],
  [/use_erasure_action/, "Use “Apply erasure” to complete an erasure request."],
  [/cancel_upcoming_sessions_first/, "Cancel this client's upcoming sessions first."],
  [/outcome_required/, "Say what was done, or why the request was declined."],
  [/received_in_future/, "The date the request arrived can't be in the future."],
  [/no_erasure_request/, "This client has no erasure request."],
  [/booking_pages_slug_reserved/, "That page link is reserved. Choose another."],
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
  [/close_episodes_first/, "Close this client's open episodes first."],
  [/client_not_active/, "Reactivate this client before opening a new episode."],
  [/discharge_summary_required/, "Write a short discharge summary to close the episode."],
  [/episode_already_closed/, "This episode is already closed."],
  [/already_primary_clinician/, "That clinician is already responsible for this episode."],
  [/transfer_target_invalid|primary clinician must be an active clinician/, "Choose an active clinician in this practice."],
  [/client_already_(archived|discharged|active)/, "The client's status has already changed. Refresh to see the latest."],
  [/consents_one_live_per_type/, "There's already a current consent for this purpose. Revoke it first if it needs replacing."],
  [/consent_not_pending/, "This consent has already been recorded or revoked. Refresh to see the latest."],
  [/consent_already_revoked/, "This consent is already revoked."],
  [/legal authority/, "Choose a guardian who has legal authority to consent for this client."],
  [/note_empty/, "Write something in the note before signing it."],
  [/episode_closed/, "This episode is closed, so it's read-only. You can still amend signed notes."],
  [/notes_one_per_session_client/, "This session already has a note. Open it from the Notes tab."],
  [/treatment_plans_one_active/, "This episode already has an active plan. Refresh to see it."],
  [/goal_not_in_episode/, "One of the linked goals isn't part of this episode's plan. Refresh and try again."],
  [/every item must be answered/, "Answer every question before saving."],
  [/answer out of range/, "One of the answers isn't a valid option."],
  [/guardian_consent_required/, "This client is a minor, so consent must be given by a linked guardian."],
  [/group_size/, "An individual session has one client; a group needs 2 to 12."],
  [/invalid_repeat/, "Choose how often the series repeats and how many sessions to book."],
  [/invalid_duration/, "Sessions are 15 minutes to 4 hours long."],
  [/session_not_scheduled/, "This session has already been cancelled, completed or moved. Refresh to see the latest."],
  [/session_has_notes/, "This session already has a note, so it can't be moved. Cancel it and book a new one instead."],
  [/session_in_future/, "You can mark this once the session has started."],
  [/individual_session_has_client/, "An individual session can only have one client."],
  [/availability_overlap/, "Two blocks of working hours overlap on the same day."],
  [/not_a_clinician/, "Choose an active clinician in this practice."],
  [/request_not_pending/, "This request has already been handled. Refresh to see the latest."],
  [/request_in_past/, "This request's time has passed. Decline it and contact the person instead."],
  [/waitlist_entry_closed/, "This waitlist entry is already closed."],
  [/waitlist_one_open_per_client/, "This client is already on the waitlist."],
  [/range_too_long/, "Choose a shorter date range."],
];

export function userMessage(error: unknown, fallback = "Something went wrong. Please try again.") {
  const message = error && typeof error === "object" ? String((error as { message?: unknown }).message ?? "") : "";
  for (const [pattern, text] of FRIENDLY) if (pattern.test(message)) return text;
  return fallback;
}
