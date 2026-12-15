"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logError, userMessage } from "@/app/lib/log";
import { db } from "@/app/lib/server/tenancy";
import { getPractice, isClinician } from "@/app/lib/server/practice-data";
import { goalSchema, goalUpdateSchema, reviewDateSchema } from "@/app/lib/validation/notes";
import { issuesToFieldErrors, reasonSchema } from "@/app/lib/validation/clients";
import type { FormState } from "../../../actions";

/** Treatment plan and goals. Only the episode's care team can change them (RLS). */

const uuid = z.uuid();
const ids = z.object({ clientId: uuid, episodeId: uuid });
const denied: FormState = { status: "error", message: "You don't have permission to do that." };

function field(formData: FormData, key: string) {
  return (formData.get(key) as string | null) ?? undefined;
}

async function context(formData: FormData) {
  const practice = await getPractice();
  const target = ids.safeParse({ clientId: formData.get("clientId"), episodeId: formData.get("episodeId") });
  if (!practice || !target.success || !isClinician(practice)) return null;
  return { practice, ...target.data };
}

function refresh(clientId: string, episodeId: string) {
  revalidatePath(`/clients/${clientId}/episodes/${episodeId}`);
}

function failed(event: string, error: { message?: string } | null, episodeId: string, fallback: string): FormState {
  if (error) logError(event, error, { episode_id: episodeId });
  return { status: "error", message: userMessage(error, fallback) };
}

export async function createPlanAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const c = await context(formData);
  if (!c) return denied;
  const review = reviewDateSchema.safeParse(field(formData, "reviewDate"));
  const goal = goalSchema.safeParse({ description: field(formData, "description"), interventions: field(formData, "interventions"), targetDate: field(formData, "targetDate") });
  const fieldErrors = { ...(review.success ? {} : { reviewDate: review.error.issues[0].message }), ...(goal.success ? {} : issuesToFieldErrors(goal.error)) };
  if (!review.success || !goal.success) return { status: "error", fieldErrors };

  const kc = await db();
  const planId = crypto.randomUUID();
  const plan = await kc.from("treatment_plans").insert({ id: planId, tenant_id: c.practice.tenantId, client_id: c.clientId, episode_id: c.episodeId, review_date: review.data });
  if (plan.error) return failed("plans.create_failed", plan.error, c.episodeId, "We couldn't start the plan.");
  const first = await kc.from("treatment_goals").insert({ tenant_id: c.practice.tenantId, plan_id: planId, description: goal.data.description, interventions: goal.data.interventions, target_date: goal.data.targetDate });
  if (first.error) return failed("plans.goal_failed", first.error, c.episodeId, "The plan was started, but we couldn't add the goal.");
  refresh(c.clientId, c.episodeId);
  return { status: "ok", message: "Treatment plan started." };
}

export async function updatePlanAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const c = await context(formData);
  const planId = uuid.safeParse(formData.get("planId"));
  const action = z.enum(["review", "archive"]).safeParse(formData.get("action"));
  if (!c || !planId.success || !action.success) return denied;

  let change: Record<string, unknown>;
  if (action.data === "review") {
    const review = reviewDateSchema.safeParse(field(formData, "reviewDate"));
    if (!review.success) return { status: "error", fieldErrors: { reviewDate: review.error.issues[0].message } };
    change = { review_date: review.data };
  } else {
    const reason = reasonSchema.safeParse(formData.get("reason") ?? "");
    if (!reason.success) return { status: "error", fieldErrors: { reason: reason.error.issues[0].message } };
    change = { status: "archived" };
  }
  const { error, count } = await (await db()).from("treatment_plans").update(change, { count: "exact" }).eq("id", planId.data);
  if (error || !count) return failed("plans.update_failed", error, c.episodeId, "We couldn't update the plan.");
  refresh(c.clientId, c.episodeId);
  return { status: "ok", message: action.data === "review" ? "Review date saved." : "Plan archived. You can start a new one." };
}

export async function addGoalAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const c = await context(formData);
  const planId = uuid.safeParse(formData.get("planId"));
  if (!c || !planId.success) return denied;
  const goal = goalSchema.safeParse({ description: field(formData, "description"), interventions: field(formData, "interventions"), targetDate: field(formData, "targetDate") });
  if (!goal.success) return { status: "error", fieldErrors: issuesToFieldErrors(goal.error) };

  const { error } = await (await db()).from("treatment_goals").insert({
    tenant_id: c.practice.tenantId,
    plan_id: planId.data,
    description: goal.data.description,
    interventions: goal.data.interventions,
    target_date: goal.data.targetDate,
  });
  if (error) return failed("plans.goal_failed", error, c.episodeId, "We couldn't add the goal.");
  refresh(c.clientId, c.episodeId);
  return { status: "ok", message: "Goal added." };
}

export async function updateGoalAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const c = await context(formData);
  const goalId = uuid.safeParse(formData.get("goalId"));
  if (!c || !goalId.success) return denied;
  const goal = goalUpdateSchema.safeParse({
    description: field(formData, "description"),
    interventions: field(formData, "interventions"),
    targetDate: field(formData, "targetDate"),
    status: field(formData, "status"),
    progress: field(formData, "progress"),
  });
  if (!goal.success) return { status: "error", fieldErrors: issuesToFieldErrors(goal.error) };

  const { error, count } = await (await db())
    .from("treatment_goals")
    .update(
      { description: goal.data.description, interventions: goal.data.interventions, target_date: goal.data.targetDate, status: goal.data.status, progress: goal.data.progress },
      { count: "exact" }
    )
    .eq("id", goalId.data);
  if (error || !count) return failed("plans.goal_update_failed", error, c.episodeId, "We couldn't save the goal.");
  refresh(c.clientId, c.episodeId);
  return { status: "ok", message: "Goal saved." };
}
