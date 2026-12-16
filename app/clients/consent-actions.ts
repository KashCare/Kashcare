"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { allows } from "@/app/lib/permissions";
import { consentLanguages, CURRENT_CONSENT_VERSION } from "@/app/lib/consent-templates";
import { logError, logEvent, userMessage } from "@/app/lib/log";
import { db } from "@/app/lib/server/tenancy";
import { getPractice } from "@/app/lib/server/practice-data";
import { consentSchema, issuesToFieldErrors, reasonSchema } from "@/app/lib/validation/clients";
import type { FormState } from "./actions";

/**
 * Consent. Recording stores which version of the wording was agreed to.
 * Revoking is final and needs a reason; the database enforces both, and
 * that a minor's consent comes from a guardian with legal authority.
 */

const uuid = z.uuid();
const denied: FormState = { status: "error", message: "You don't have permission to do that." };

function refresh(clientId: string) {
  revalidatePath(`/clients/${clientId}`);
  revalidatePath("/clients");
  revalidatePath("/dashboard");
}

export async function recordConsentAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  const clientId = uuid.safeParse(formData.get("clientId"));
  if (!practice || !clientId.success || !allows(practice.roles, "consent", "create")) return denied;

  const parsed = consentSchema.safeParse({
    type: formData.get("type") ?? undefined,
    status: formData.get("status") === "pending" ? "pending" : "granted",
    method: formData.get("method") || undefined,
    givenBy: formData.get("givenBy") === "guardian" ? "guardian" : "client",
    guardianId: (formData.get("guardianId") as string | null) ?? undefined,
    acknowledged: formData.get("acknowledged") === "on",
    language: formData.get("language") === "hi" ? "hi" : "en",
  });
  if (!parsed.success) return { status: "error", message: "Please fix the highlighted fields.", fieldErrors: issuesToFieldErrors(parsed.error) };
  const c = parsed.data;
  const version = CURRENT_CONSENT_VERSION[c.type];
  // Only record a language the wording actually exists in.
  const language = consentLanguages(version).includes(c.language) ? c.language : "en";

  const { error } = await (await db()).from("consents").insert({
    tenant_id: practice.tenantId,
    client_id: clientId.data,
    type: c.type,
    status: c.status,
    method: c.status === "granted" ? c.method : null,
    given_by: c.givenBy,
    guardian_id: c.givenBy === "guardian" ? c.guardianId : null,
    template_version: version,
    language,
  });
  if (error) {
    logError("consents.record_failed", error, { client_id: clientId.data });
    return { status: "error", message: userMessage(error, "We couldn't record the consent.") };
  }
  logEvent("consents.recorded", { client_id: clientId.data, type: c.type, status: c.status });
  refresh(clientId.data);
  return { status: "ok", message: c.status === "granted" ? "Consent recorded." : "Consent marked as requested." };
}

export async function confirmConsentAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  const ids = z.object({ clientId: uuid, consentId: uuid }).safeParse({ clientId: formData.get("clientId"), consentId: formData.get("consentId") });
  if (!practice || !ids.success) return denied;
  const method = z.enum(["in_person_signature", "electronic", "verbal_recorded"]).safeParse(formData.get("method"));
  const acknowledged = formData.get("acknowledged") === "on";
  const fieldErrors: Record<string, string> = {};
  if (!method.success) fieldErrors.method = "Say how consent was given.";
  if (!acknowledged) fieldErrors.acknowledged = "Confirm the wording was explained and agreed to.";
  if (!method.success || !acknowledged) return { status: "error", fieldErrors };

  const { error } = await (await db()).rpc("confirm_consent", { p_consent: ids.data.consentId, p_method: method.data });
  if (error) {
    logError("consents.confirm_failed", error, { consent_id: ids.data.consentId });
    return { status: "error", message: userMessage(error, "We couldn't confirm the consent.") };
  }
  refresh(ids.data.clientId);
  return { status: "ok", message: "Consent recorded." };
}

export async function revokeConsentAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  const ids = z.object({ clientId: uuid, consentId: uuid }).safeParse({ clientId: formData.get("clientId"), consentId: formData.get("consentId") });
  if (!practice || !ids.success) return denied;
  const reason = reasonSchema.safeParse(formData.get("reason") ?? "");
  if (!reason.success) return { status: "error", fieldErrors: { reason: reason.error.issues[0].message } };

  const { error } = await (await db()).rpc("revoke_consent", { p_consent: ids.data.consentId, p_reason: reason.data });
  if (error) {
    logError("consents.revoke_failed", error, { consent_id: ids.data.consentId });
    return { status: "error", message: userMessage(error, "We couldn't revoke the consent.") };
  }
  logEvent("consents.revoked", { consent_id: ids.data.consentId });
  refresh(ids.data.clientId);
  return { status: "ok", message: "Consent revoked." };
}
