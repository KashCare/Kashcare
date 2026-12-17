import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException } from "@nestjs/common";
import type { Response } from "express";

import { log } from "./log.js";
import { routeOf, type RequestWithContext } from "./request-context.js";

/**
 * Turns every error into `{ error: { code, message, requestId } }`.
 *
 * Database errors raised by the KashCare functions carry a stable snake_case
 * code as their message (for example `not_found`, `close_episodes_first`) and
 * a meaningful SQLSTATE; those map to an HTTP status and pass through. Any
 * other database message is replaced with a generic one, because Postgres
 * messages and details can quote the data involved.
 */

const CODE = /^[a-z][a-z0-9_]{2,63}$/;

const STATUS_BY_SQLSTATE: Record<string, number> = {
  P0002: 404, // raised not_found
  "28000": 401, // raised not_authenticated / mfa_required
  "42501": 403, // insufficient privilege / RLS / raised forbidden
  "22023": 422, // raised business-rule violation (invalid parameter value)
  "23514": 422, // check violation / raised business rule
  "23503": 422, // foreign key violation (e.g. an episode of another client)
  "23505": 409, // unique violation
  "23P01": 409, // exclusion violation (e.g. slot taken)
  "22P02": 400, // invalid text representation (bad uuid, enum)
  "54000": 429, // raised too_many_requests
  "57014": 503, // statement timeout
};

const GENERIC: Record<number, { code: string; message: string }> = {
  400: { code: "bad_request", message: "The request is not valid." },
  401: { code: "not_authenticated", message: "Sign in to continue." },
  403: { code: "forbidden", message: "You don't have access to this." },
  404: { code: "not_found", message: "Not found." },
  409: { code: "conflict", message: "This conflicts with an existing record." },
  413: { code: "payload_too_large", message: "The request is too large." },
  422: { code: "rule_violation", message: "This change isn't allowed." },
  429: { code: "too_many_requests", message: "Too many requests. Wait a moment and try again." },
  503: { code: "unavailable", message: "The service is busy. Try again shortly." },
  500: { code: "internal_error", message: "Something went wrong on our side." },
};

/** Messages for database codes that deserve a specific explanation. */
const KNOWN: Record<string, string> = {
  mfa_required: "Enter the code from your authenticator app to continue.",
  not_authenticated: "Sign in to continue.",
  episode_closed: "This episode is closed, so nothing new can be added to it.",
  assessment_retired: "This version of the assessment has been retired.",
  answers_incomplete: "Answer every item before saving.",
  answer_out_of_range: "One of the answers isn't an option on this scale.",
  assessment_unavailable: "That assessment isn't available in this practice.",
  clinician_required: "Only an active clinician can record assessment results.",
  reason_required: "Give a short reason.",
  link_unavailable: "This link can't be used. It may have expired, been used already or been cancelled. Ask your clinician for a new one.",
  link_not_waiting: "This link has already been completed, cancelled or has expired.",
  link_validity_invalid: "A link can be valid for 1 to 30 days.",
};

/**
 * Older database functions raise sentences rather than codes. These are
 * matched exactly (or by their leading code) and given a stable code.
 */
const LEGACY: [RegExp, string][] = [
  [/^episode_closed: /, "episode_closed"],
  [/^every item must be answered$/, "answers_incomplete"],
  [/^answer out of range$/, "answer_out_of_range"],
  [/^assessment is not available to this practice$/, "assessment_unavailable"],
  [/^assessments must be administered by an active clinician$/, "clinician_required"],
];

const generic = (status: number) => GENERIC[status] ?? (status >= 500 ? GENERIC[500] : GENERIC[400]);

type DbError = Error & { code: string; severity?: string };
const isDbError = (error: unknown): error is DbError =>
  error instanceof Error && typeof (error as DbError).code === "string" && /^[0-9A-Z]{5}$/.test((error as DbError).code);

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<RequestWithContext>();
    const res = ctx.getResponse<Response>();
    const requestId = req.requestId;

    let status = 500;
    let code = GENERIC[500].code;
    let message = GENERIC[500].message;
    let sqlstate: string | undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      const fallback = generic(status);
      const given = typeof body === "object" && body !== null ? (body as { code?: unknown; message?: unknown }) : {};
      code = typeof given.code === "string" && CODE.test(given.code) ? given.code : fallback.code;
      message = typeof given.code === "string" && typeof given.message === "string" ? given.message : fallback.message;
    } else if (isDbError(exception)) {
      sqlstate = exception.code;
      status = STATUS_BY_SQLSTATE[sqlstate] ?? 500;
      const fallback = generic(status);
      const raised = CODE.test(exception.message)
        ? exception.message
        : (LEGACY.find(([pattern]) => pattern.test(exception.message))?.[1] ?? null);
      code = status < 500 && raised ? raised : fallback.code;
      message = KNOWN[code] ?? fallback.message;
      if (code === "not_found_or_forbidden") status = 404;
    }

    if (status >= 500) {
      log.error("request.failed", { route: routeOf(req), status, code, sqlstate, request_id: requestId });
    }
    res.status(status).json({ error: { code, message, requestId } });
  }
}
