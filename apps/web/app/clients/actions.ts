"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { allows } from "@/app/lib/permissions";
import { logError, logEvent, userMessage } from "@/app/lib/log";
import { db } from "@/app/lib/server/tenancy";
import { getPractice, isClinician, isFrontOffice } from "@/app/lib/server/practice-data";
import { clientSchema, episodeSchema, guardianSchema, issuesToFieldErrors, reasonSchema } from "@/app/lib/validation/clients";

/**
 * Client and episode actions. Each validates its input, checks the user's
 * role on the server, then calls the database, which checks again (RLS and
 * the lifecycle functions).
 */

export type FormState = { status: "idle" | "error" | "ok"; message?: string; fieldErrors?: Record<string, string> };

const FIELD_KEYS = [
  "firstName", "lastName", "preferredName", "dateOfBirth", "gender", "phone", "email", "preferredLanguage",
  "referralSource", "emergencyContactName", "emergencyContactPhone", "emergencyContactRelation", "primaryClinicianId",
] as const;

function fields(formData: FormData, keys: readonly string[]) {
  return Object.fromEntries(keys.map((key) => [key, (formData.get(key) as string | null) ?? undefined]));
}

const uuid = z.uuid();
const denied: FormState = { status: "error", message: "You don't have permission to do that." };
const signedOut: FormState = { status: "error", message: "Your session has ended. Please sign in again." };

function toRow(value: z.infer<typeof clientSchema>) {
  return {
    first_name: value.firstName,
    last_name: value.lastName,
    preferred_name: value.preferredName,
    date_of_birth: value.dateOfBirth,
    gender: value.gender,
    phone: value.phone,
    email: value.email,
    preferred_language: value.preferredLanguage,
    referral_source: value.referralSource,
    emergency_contact_name: value.emergencyContactName,
    emergency_contact_phone: value.emergencyContactPhone,
    emergency_contact_relation: value.emergencyContactRelation,
  };
}

export async function createClientAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  if (!practice) return signedOut;
  if (!allows(practice.roles, "client", "create")) return denied;

  const parsed = clientSchema.safeParse(fields(formData, FIELD_KEYS));
  if (!parsed.success) return { status: "error", message: "Please fix the highlighted fields.", fieldErrors: issuesToFieldErrors(parsed.error) };

  // Clinicians without a front-office role can only register their own clients.
  const primary = isFrontOffice(practice) ? parsed.data.primaryClinicianId : practice.userId;
  const id = randomUUID();
  const { error } = await (await db())
    .from("clients")
    .insert({ id, tenant_id: practice.tenantId, ...toRow(parsed.data), primary_clinician_id: primary });
  if (error) {
    logError("clients.create_failed", error, { tenant_id: practice.tenantId });
    return { status: "error", message: userMessage(error, "We couldn't add the client. Please try again.") };
  }
  logEvent("clients.created", { tenant_id: practice.tenantId, client_id: id });
  revalidatePath("/clients");
  redirect(`/clients/${id}`);
}

export async function updateClientAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  if (!practice) return signedOut;
  const clientId = uuid.safeParse(formData.get("clientId"));
  if (!clientId.success || !allows(practice.roles, "client", "update")) return denied;

  const parsed = clientSchema.safeParse(fields(formData, FIELD_KEYS));
  if (!parsed.success) return { status: "error", message: "Please fix the highlighted fields.", fieldErrors: issuesToFieldErrors(parsed.error) };

  const row: Record<string, unknown> = toRow(parsed.data);
  if (isFrontOffice(practice)) row.primary_clinician_id = parsed.data.primaryClinicianId;

  const { error, count } = await (await db()).from("clients").update(row, { count: "exact" }).eq("id", clientId.data);
  if (error || !count) {
    if (error) logError("clients.update_failed", error, { client_id: clientId.data });
    return { status: "error", message: userMessage(error, "We couldn't save the changes.") };
  }
  revalidatePath(`/clients/${clientId.data}`);
  revalidatePath("/clients");
  return { status: "ok", message: "Client details saved." };
}

export async function addGuardianAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  if (!practice) return signedOut;
  const clientId = uuid.safeParse(formData.get("clientId"));
  if (!clientId.success || !allows(practice.roles, "client", "update")) return denied;

  const parsed = guardianSchema.safeParse({
    ...fields(formData, ["fullName", "relationship", "phone", "email"]),
    hasLegalAuthority: formData.get("hasLegalAuthority") === "on",
  });
  if (!parsed.success) return { status: "error", message: "Please fix the highlighted fields.", fieldErrors: issuesToFieldErrors(parsed.error) };

  const { error } = await (await db()).rpc("add_client_guardian", {
    p_client: clientId.data,
    p_full_name: parsed.data.fullName,
    p_relationship: parsed.data.relationship,
    p_phone: parsed.data.phone,
    p_email: parsed.data.email,
    p_has_legal_authority: parsed.data.hasLegalAuthority,
  });
  if (error) {
    logError("clients.guardian_failed", error, { client_id: clientId.data });
    return { status: "error", message: userMessage(error, "We couldn't add the guardian.") };
  }
  revalidatePath(`/clients/${clientId.data}`);
  return { status: "ok", message: "Guardian added." };
}

const LIFECYCLE = { archive: "archive_client", discharge: "discharge_client", reactivate: "reactivate_client" } as const;

export async function clientLifecycleAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  if (!practice) return signedOut;
  const clientId = uuid.safeParse(formData.get("clientId"));
  const action = z.enum(["archive", "discharge", "reactivate"]).safeParse(formData.get("action"));
  if (!clientId.success || !action.success) return denied;
  if (action.data === "discharge" && !isClinician(practice)) return denied;

  const reason = reasonSchema.safeParse(formData.get("reason") ?? "");
  if (!reason.success) return { status: "error", fieldErrors: { reason: reason.error.issues[0].message } };

  const { error } = await (await db()).rpc(LIFECYCLE[action.data], { p_client: clientId.data, p_reason: reason.data });
  if (error) {
    logError(`clients.${action.data}_failed`, error, { client_id: clientId.data });
    return { status: "error", message: userMessage(error) };
  }
  revalidatePath(`/clients/${clientId.data}`);
  revalidatePath("/clients");
  const done = { archive: "Client archived.", discharge: "Client discharged.", reactivate: "Client reactivated." } as const;
  return { status: "ok", message: done[action.data] };
}

export async function openEpisodeAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  if (!practice) return signedOut;
  const clientId = uuid.safeParse(formData.get("clientId"));
  if (!clientId.success || !allows(practice.roles, "episode", "create")) return denied;

  const parsed = episodeSchema.safeParse(fields(formData, ["startDate", "presentingConcern"]));
  if (!parsed.success) return { status: "error", fieldErrors: issuesToFieldErrors(parsed.error) };

  const id = randomUUID();
  const { error } = await (await db()).from("episodes").insert({
    id,
    tenant_id: practice.tenantId,
    client_id: clientId.data,
    primary_clinician_id: practice.userId,
    start_date: parsed.data.startDate,
    presenting_concern: parsed.data.presentingConcern,
  });
  if (error) {
    logError("episodes.open_failed", error, { client_id: clientId.data });
    return { status: "error", message: userMessage(error, "We couldn't open the episode.") };
  }
  logEvent("episodes.opened", { client_id: clientId.data, episode_id: id });
  revalidatePath(`/clients/${clientId.data}`);
  redirect(`/clients/${clientId.data}/episodes/${id}`);
}
