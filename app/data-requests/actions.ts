"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/app/clients/actions";
import { logError, logEvent, userMessage } from "@/app/lib/log";
import { getPractice, isAdmin, isClinician, isFrontOffice } from "@/app/lib/server/practice-data";
import { db } from "@/app/lib/server/tenancy";
import { issuesToFieldErrors, reasonSchema } from "@/app/lib/validation/clients";
import { closeRequestSchema, dataRequestSchema, privacySettingsSchema } from "@/app/lib/validation/data-rights";

/**
 * DPDP data rights. Each action checks the user's role, then calls a database
 * function that checks again and writes the audit trail. Request summaries
 * and outcomes are never written to application logs.
 */

const uuid = z.uuid();
const denied: FormState = { status: "error", message: "You don't have permission to do that." };
const signedOut: FormState = { status: "error", message: "Your session has ended. Please sign in again." };

function refresh(clientId?: string | null) {
  revalidatePath("/data-requests");
  if (clientId) revalidatePath(`/clients/${clientId}`);
}

const text = (formData: FormData, key: string) => (formData.get(key) as string | null) ?? undefined;

export async function logDataRequestAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  if (!practice) return signedOut;
  if (!isFrontOffice(practice) && !isClinician(practice)) return denied;

  const parsed = dataRequestSchema.safeParse({
    kind: text(formData, "kind"),
    clientId: text(formData, "clientId"),
    receivedVia: text(formData, "receivedVia"),
    receivedOn: text(formData, "receivedOn"),
    requesterName: text(formData, "requesterName"),
    requesterRelation: text(formData, "requesterRelation") || undefined,
    contact: text(formData, "contact"),
    summary: text(formData, "summary"),
  });
  if (!parsed.success) return { status: "error", message: "Please fix the highlighted fields.", fieldErrors: issuesToFieldErrors(parsed.error) };
  const r = parsed.data;

  const { data, error } = await (await db()).rpc("log_data_request", {
    p_tenant: practice.tenantId,
    p_client: r.clientId,
    p_kind: r.kind,
    p_received_via: r.receivedVia,
    p_received_on: r.receivedOn,
    p_requester_name: r.requesterName,
    p_requester_relation: r.requesterRelation,
    p_contact: r.contact,
    p_summary: r.summary,
  });
  if (error) {
    logError("data_requests.log_failed", error, { tenant_id: practice.tenantId, kind: r.kind });
    return { status: "error", message: userMessage(error, "We couldn't log the request.") };
  }
  logEvent("data_requests.logged", { tenant_id: practice.tenantId, kind: r.kind });
  refresh(r.clientId);
  return { status: "ok", message: `Request ${String(data)} logged. Reply by the date shown.` };
}

export async function closeDataRequestAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  if (!practice) return signedOut;
  const id = uuid.safeParse(formData.get("requestId"));
  if (!id.success) return denied;
  const parsed = closeRequestSchema.safeParse({ status: text(formData, "status"), outcome: text(formData, "outcome") });
  if (!parsed.success) return { status: "error", fieldErrors: issuesToFieldErrors(parsed.error) };

  const { error } = await (await db()).rpc("close_data_request", { p_request: id.data, p_status: parsed.data.status, p_outcome: parsed.data.outcome });
  if (error) {
    logError("data_requests.close_failed", error, { request_id: id.data });
    return { status: "error", message: userMessage(error, "We couldn't close the request.") };
  }
  logEvent("data_requests.closed", { request_id: id.data, status: parsed.data.status });
  refresh(text(formData, "clientId"));
  return { status: "ok", message: parsed.data.status === "completed" ? "Request marked as done." : "Request declined." };
}

export async function applyErasureAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  if (!practice) return signedOut;
  if (!isAdmin(practice)) return denied;
  const id = uuid.safeParse(formData.get("requestId"));
  if (!id.success) return denied;
  if (formData.get("confirmed") !== "on") return { status: "error", fieldErrors: { confirmed: "Confirm you've checked the record can be restricted." } };

  const { error } = await (await db()).rpc("apply_erasure_request", { p_request: id.data });
  if (error) {
    logError("data_requests.erasure_failed", error, { request_id: id.data });
    return { status: "error", message: userMessage(error, "We couldn't apply the erasure request.") };
  }
  logEvent("data_requests.erasure_applied", { request_id: id.data });
  refresh(text(formData, "clientId"));
  revalidatePath("/clients");
  return { status: "ok", message: "Contact details removed. The record is restricted until its retention period ends." };
}

export async function completeErasureAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  if (!practice) return signedOut;
  if (!isAdmin(practice)) return denied;
  const id = uuid.safeParse(formData.get("clientId"));
  if (!id.success) return denied;
  const reason = reasonSchema.safeParse(formData.get("reason") ?? "");
  if (!reason.success) return { status: "error", fieldErrors: { reason: reason.error.issues[0].message } };

  const { error } = await (await db()).rpc("complete_erasure", { p_client: id.data, p_reason: reason.data });
  if (error) {
    logError("data_requests.complete_erasure_failed", error, { client_id: id.data });
    return { status: "error", message: userMessage(error, "We couldn't complete the erasure.") };
  }
  logEvent("data_requests.erasure_completed", { client_id: id.data });
  refresh();
  revalidatePath("/clients");
  return { status: "ok", message: "Erasure completed." };
}

export async function savePrivacySettingsAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  if (!practice) return signedOut;
  if (!isAdmin(practice)) return denied;
  const parsed = privacySettingsSchema.safeParse({
    officer: text(formData, "officer"),
    email: text(formData, "email"),
    phone: text(formData, "phone"),
    retentionYears: text(formData, "retentionYears"),
  });
  if (!parsed.success) return { status: "error", message: "Please fix the highlighted fields.", fieldErrors: issuesToFieldErrors(parsed.error) };
  const s = parsed.data;

  const { error, count } = await (await db())
    .from("tenants")
    .update(
      { grievance_officer_name: s.officer, grievance_email: s.email, grievance_phone: s.phone, retention_years: s.retentionYears },
      { count: "exact" }
    )
    .eq("id", practice.tenantId);
  if (error || count === 0) {
    if (error) logError("privacy.settings_failed", error, { tenant_id: practice.tenantId });
    return { status: "error", message: error ? userMessage(error, "We couldn't save the settings.") : denied.message };
  }
  logEvent("privacy.settings_saved", { tenant_id: practice.tenantId });
  revalidatePath("/data-requests/settings");
  revalidatePath("/data-requests");
  return { status: "ok", message: "Privacy settings saved." };
}
