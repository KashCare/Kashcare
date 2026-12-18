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
  413: { code: "payload_too_large", message: "That's too large. Files can be up to 10 MB." },
  422: { code: "rule_violation", message: "This change isn't allowed." },
  429: { code: "too_many_requests", message: "Too many requests. Wait a moment and try again." },
  503: { code: "unavailable", message: "The service is busy. Try again shortly." },
  500: { code: "internal_error", message: "Something went wrong on our side." },
};

/** Messages for database codes that deserve a specific explanation. */
const KNOWN: Record<string, string> = {
  reminders_invalid: "Choose when reminders go.",
  how_agreed_required: "Choose how the client agreed to messages.",
  contact_preferences_invalid: "Choose yes or no for each way of sending.",
  phone_missing: "Add the client's phone number first.",
  email_missing: "Add the client's email address first.",
  contact_not_allowed: "The client hasn't agreed to messages this way. Record their agreement on their page first.",
  channel_invalid: "Choose WhatsApp or email.",
  link_not_found: "That link wasn't found, or it's no longer open.",
  message_kind_invalid: "That kind of message can't be sent.",
  too_many_messages: "That's a lot of messages to one client in an hour. Wait a while before sending more.",
  mfa_required: "Enter the code from your authenticator app to continue.",
  not_authenticated: "Sign in to continue.",
  episode_closed: "This episode is closed, so nothing new can be added to it.",
  assessment_retired: "This version of the assessment has been retired.",
  answers_incomplete: "Answer every item before saving.",
  answer_out_of_range: "One of the answers isn't an option on this scale.",
  assessment_unavailable: "That assessment isn't available in this practice.",
  clinician_required: "Only an active clinician can record assessment results.",
  reason_required: "Give a short reason.",
  link_unavailable: "This link can't be used. It may have expired, been used already or been cancelled. Ask the practice for a new one.",
  link_not_waiting: "This link has already been completed, cancelled or has expired.",
  link_validity_invalid: "That's longer than a link can last.",
  invoice_not_found: "That invoice wasn't found.",
  client_not_found: "That client wasn't found.",
  payment_not_found: "That payment wasn't found.",
  invoice_lines_invalid: "Check the invoice lines: each needs a description of up to 200 characters and an amount from ₹0 to ₹1,00,000.",
  session_not_billable: "Only this client's completed or missed sessions can be invoiced.",
  session_already_billed: "One of these sessions is already on another invoice.",
  invoice_notes_too_long: "Keep notes to 500 characters.",
  invoice_not_draft: "Only a draft can be changed. Void the invoice and reissue it instead.",
  invoice_not_issued: "Only an issued invoice can be voided.",
  invoice_not_void: "Only a void invoice can be reissued.",
  invoice_already_reissued: "This invoice has already been reissued.",
  invoice_empty: "An invoice needs an amount to pay before it can be issued.",
  issue_date_invalid: "The issue date can be today or up to 30 days back.",
  due_before_issue: "The due date can't be before the issue date.",
  invoice_has_payments: "Reverse or refund the payments on this invoice before voiding it. A refund still with the gateway has to finish first.",
  invoice_not_payable: "Only an issued invoice that isn't fully paid can take a payment.",
  invoice_issued_locked: "An issued invoice can't be changed.",
  payment_amount_invalid: "Enter an amount above zero.",
  payment_method_required: "Choose how the payment was made.",
  payment_date_invalid: "The payment date can't be in the future.",
  payment_reference_too_long: "Keep the reference to 80 characters.",
  payment_exceeds_balance: "That's more than the amount still owed.",
  payment_not_reversible: "Only a payment recorded by hand, not yet reversed, can be reversed. Refund an online payment instead.",
  payment_has_refunds: "Money has been refunded against this payment, so it can't be reversed.",
  payment_not_refundable: "Only a payment that stands can be refunded.",
  refund_amount_invalid: "Enter an amount above zero.",
  refund_exceeds_payment: "That's more than is left to refund on this payment.",
  invoice_already_paid: "This invoice has been paid. Nothing more is owed.",
  payment_method_invalid: "Choose UPI or card.",
  checkout_limit: "Too many payment attempts on this link. Try again in an hour.",
  online_payments_off: "Online payments aren't available here.",
  order_not_found: "That payment wasn't started here, or has expired. Go back and start again.",
  report_range_invalid: "Choose a start date on or before the end date, within a year (two years for the GST summary).",
  resource_not_found: "That resource wasn't found.",
  resource_title_invalid: "Give it a title of 2 to 200 characters.",
  resource_description_invalid: "Keep the description under 2,000 characters.",
  resource_source_invalid: "Keep the source under 300 characters.",
  resource_rights_invalid: "Choose what rights the practice has over it.",
  resource_url_invalid: "Use a full address starting with https://.",
  resource_kind_invalid: "Add either a file or a link, not both.",
  resource_file_missing: "Choose a file to upload.",
  resource_file_too_large: "Files can be up to 10 MB.",
  resource_file_type: "Only PDF, PNG and JPEG files can be added. The file's contents must match its type.",
  resource_file_name_invalid: "The file needs a name.",
  resource_quota_exceeded: "This practice's files would go over 100 MB. Remove files you no longer need, or add a link instead.",
  resource_archived: "This resource is archived. Restore it first.",
  resource_not_archived: "This resource isn't archived.",
  resource_file_removed: "This file has been removed.",
  resource_not_shareable: "This resource is marked for practitioners only, so it can't be shared with clients.",
  link_not_active: "This link has already been cancelled or has expired.",
  resource_immutable: "This can't be changed.",
  payment_locked: "A recorded payment can't be changed. Reverse it instead.",
  billing_details_invalid: "Check the legal name (2 to 120 characters) and address (up to 300).",
  gstin_invalid: "Enter a valid 15-character GSTIN.",
  state_code_invalid: "Choose a valid state.",
  gstin_state_mismatch: "The GSTIN's first two digits must match the state.",
  sac_code_invalid: "Enter a 4 to 8 digit SAC code.",
  due_days_invalid: "Invoices can be due in 0 to 90 days.",
  fee_invalid: "The default fee can be ₹0 to ₹1,00,000.",
  gst_details_required: "To charge GST, add the legal name, address, GSTIN, state and SAC code.",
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
