"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logError, logEvent, userMessage } from "@/app/lib/log";
import { db } from "@/app/lib/server/tenancy";
import { getPractice, isClinician } from "@/app/lib/server/practice-data";
import { dischargeSummarySchema, intakeSchema, issuesToFieldErrors, reasonSchema } from "@/app/lib/validation/clients";
import type { IntakeContent } from "@/app/lib/practice-types";
import type { FormState } from "../../../actions";

/** Episode actions for the care team. The database re-checks every one. */

const uuid = z.uuid();
const ids = z.object({ clientId: uuid, episodeId: uuid });
const denied: FormState = { status: "error", message: "You don't have permission to do that." };

function refresh(clientId: string, episodeId: string) {
  revalidatePath(`/clients/${clientId}/episodes/${episodeId}`);
  revalidatePath(`/clients/${clientId}`);
  revalidatePath("/dashboard");
}

export type IntakeResult = FormState & { noteId?: string; signed?: boolean };

/** Saves the intake as a draft note on the episode, and optionally signs it. */
export async function saveIntakeAction(input: {
  clientId: string;
  episodeId: string;
  noteId: string | null;
  content: IntakeContent;
  sign: boolean;
}): Promise<IntakeResult> {
  const practice = await getPractice();
  const target = ids.safeParse(input);
  if (!practice || !target.success || !isClinician(practice)) return denied;
  if (input.noteId !== null && !uuid.safeParse(input.noteId).success) return denied;

  const parsed = intakeSchema.safeParse(input.content);
  if (!parsed.success) {
    return { status: "error", message: "Please fix the highlighted fields.", fieldErrors: issuesToFieldErrors(parsed.error) };
  }

  const kc = await db();
  let noteId = input.noteId;
  if (noteId === null) {
    noteId = randomUUID();
    const { error } = await kc.from("notes").insert({
      id: noteId,
      tenant_id: practice.tenantId,
      client_id: target.data.clientId,
      episode_id: target.data.episodeId,
      author_id: practice.userId,
      template: "intake",
      content: parsed.data,
    });
    if (error) {
      logError("intake.create_failed", error, { episode_id: target.data.episodeId });
      return { status: "error", message: userMessage(error, "We couldn't save the intake.") };
    }
  } else {
    const { error, count } = await kc.from("notes").update({ content: parsed.data }, { count: "exact" }).eq("id", noteId);
    if (error || !count) {
      if (error) logError("intake.update_failed", error, { note_id: noteId });
      return { status: "error", message: userMessage(error, "This intake can no longer be edited.") };
    }
  }

  if (input.sign) {
    const { error } = await kc.rpc("sign_note", { p_note: noteId });
    if (error) {
      logError("intake.sign_failed", error, { note_id: noteId });
      return { status: "error", noteId, message: userMessage(error, "Saved, but we couldn't sign the intake.") };
    }
    logEvent("intake.signed", { note_id: noteId });
  }

  refresh(target.data.clientId, target.data.episodeId);
  return { status: "ok", noteId, signed: input.sign, message: input.sign ? "Intake signed and locked." : "Draft saved." };
}

export async function updateConcernAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  const target = ids.safeParse({ clientId: formData.get("clientId"), episodeId: formData.get("episodeId") });
  if (!practice || !target.success || !isClinician(practice)) return denied;
  const concern = z.string().trim().max(2000, "Keep it under 2,000 characters.").safeParse(formData.get("presentingConcern") ?? "");
  if (!concern.success) return { status: "error", fieldErrors: { presentingConcern: concern.error.issues[0].message } };

  const { error, count } = await (await db())
    .from("episodes")
    .update({ presenting_concern: concern.data || null }, { count: "exact" })
    .eq("id", target.data.episodeId);
  if (error || !count) {
    if (error) logError("episodes.update_failed", error, { episode_id: target.data.episodeId });
    return { status: "error", message: userMessage(error, "We couldn't save the change.") };
  }
  refresh(target.data.clientId, target.data.episodeId);
  return { status: "ok", message: "Saved." };
}

export async function episodeStatusAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  const target = ids.safeParse({ clientId: formData.get("clientId"), episodeId: formData.get("episodeId") });
  const action = z.enum(["close", "hold", "resume", "transfer"]).safeParse(formData.get("action"));
  if (!practice || !target.success || !action.success) return denied;

  const kc = await db();
  let result;
  if (action.data === "close") {
    const summary = dischargeSummarySchema.safeParse(formData.get("summary") ?? "");
    if (!summary.success) return { status: "error", fieldErrors: { summary: summary.error.issues[0].message } };
    result = await kc.rpc("close_episode", { p_episode: target.data.episodeId, p_discharge_summary: summary.data });
  } else if (action.data === "transfer") {
    const to = uuid.safeParse(formData.get("toClinicianId"));
    const reason = reasonSchema.safeParse(formData.get("reason") ?? "");
    const fieldErrors: Record<string, string> = {};
    if (!to.success) fieldErrors.toClinicianId = "Choose who should take over.";
    if (!reason.success) fieldErrors.reason = reason.error.issues[0].message;
    if (!to.success || !reason.success) return { status: "error", fieldErrors };
    result = await kc.rpc("transfer_episode", { p_episode: target.data.episodeId, p_to_clinician: to.data, p_reason: reason.data });
  } else {
    const reason = reasonSchema.safeParse(formData.get("reason") ?? "");
    if (!reason.success) return { status: "error", fieldErrors: { reason: reason.error.issues[0].message } };
    result = await kc.rpc("set_episode_on_hold", {
      p_episode: target.data.episodeId,
      p_on_hold: action.data === "hold",
      p_reason: reason.data,
    });
  }

  if (result.error) {
    logError(`episodes.${action.data}_failed`, result.error, { episode_id: target.data.episodeId });
    return { status: "error", message: userMessage(result.error) };
  }
  refresh(target.data.clientId, target.data.episodeId);
  const done = { close: "Episode closed.", hold: "Episode put on hold.", resume: "Episode resumed.", transfer: "Episode transferred." } as const;
  return { status: "ok", message: done[action.data] };
}
