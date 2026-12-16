"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logError, logEvent, userMessage } from "@/app/lib/log";
import { db } from "@/app/lib/server/tenancy";
import { getPractice, isClinician, listAssessmentDefinitions } from "@/app/lib/server/practice-data";
import { answersSchema } from "@/app/lib/validation/notes";
import { reasonSchema } from "@/app/lib/validation/clients";
import type { FormState } from "../../../actions";

/**
 * Assessment results. The database scores each result from its answers and
 * the scale's published bands; KashCare records the band and doesn't
 * interpret it. Scores and answers are never logged.
 */

const uuid = z.uuid();
const denied: FormState = { status: "error", message: "You don't have permission to do that." };

export async function recordAssessmentAction(input: {
  clientId: string;
  episodeId: string;
  assessmentId: string;
  answers: (number | null)[];
}): Promise<FormState> {
  const practice = await getPractice();
  const target = z.object({ clientId: uuid, episodeId: uuid, assessmentId: uuid }).safeParse(input);
  if (!practice || !target.success || !isClinician(practice)) return denied;

  const definition = (await listAssessmentDefinitions()).find((a) => a.id === target.data.assessmentId);
  if (!definition) return { status: "error", message: "That assessment isn't available." };
  const answers = answersSchema(definition.items.length, definition.itemMax).safeParse(input.answers);
  if (!answers.success) return { status: "error", message: answers.error.issues[0].message };

  const { error } = await (await db()).from("assessment_results").insert({
    tenant_id: practice.tenantId,
    client_id: target.data.clientId,
    episode_id: target.data.episodeId,
    assessment_id: definition.id,
    answers: answers.data,
  });
  if (error) {
    logError("assessments.record_failed", error, { episode_id: target.data.episodeId });
    return { status: "error", message: userMessage(error, "We couldn't save the result.") };
  }
  logEvent("assessments.recorded", { episode_id: target.data.episodeId, scale: definition.code });
  revalidatePath(`/clients/${target.data.clientId}/episodes/${target.data.episodeId}`);
  return { status: "ok", message: `${definition.code.toUpperCase().replace(/(\D)(\d)/, "$1-$2")} saved.` };
}

/** Removes a result entered in error (a soft delete with a reason). */
export async function removeAssessmentAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  const ids = z.object({ clientId: uuid, episodeId: uuid, resultId: uuid }).safeParse(Object.fromEntries(formData));
  if (!practice || !ids.success || !isClinician(practice)) return denied;
  const reason = reasonSchema.safeParse(formData.get("reason") ?? "");
  if (!reason.success) return { status: "error", fieldErrors: { reason: reason.error.issues[0].message } };

  const { error } = await (await db()).rpc("soft_delete", { p_entity: "assessment_results", p_id: ids.data.resultId, p_reason: reason.data });
  if (error) {
    logError("assessments.remove_failed", error, { result_id: ids.data.resultId });
    return { status: "error", message: userMessage(error, "We couldn't remove the result.") };
  }
  revalidatePath(`/clients/${ids.data.clientId}/episodes/${ids.data.episodeId}`);
  return { status: "ok", message: "Result removed." };
}
