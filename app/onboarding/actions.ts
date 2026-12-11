"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/src/lib/supabase/server";
import { logError, logEvent, userMessage } from "@/app/lib/log";
import { TENANCY_ENABLED } from "@/app/lib/server/tenancy";
import { fieldErrors, practiceSetupSchema, rupeesToPaise, type FieldErrors, type PracticeSetup } from "@/app/lib/validation/practice";

export type CreatePracticeResult = { ok: false; message?: string; fieldErrors?: FieldErrors };

/**
 * Creates a practice and makes the signed-in user its owner, in one
 * transaction (kashcare.create_tenant). Validated again here: server
 * actions can be called directly, not only through the form.
 */
export async function createPractice(input: PracticeSetup): Promise<CreatePracticeResult> {
  if (!TENANCY_ENABLED) {
    return { ok: false, message: "Practice setup isn't connected to a database yet." };
  }

  const parsed = practiceSetupSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: "Please fix the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  }
  const value = parsed.data;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    return { ok: false, message: "Your session has ended. Please sign in again." };
  }

  const { data: tenantId, error } = await supabase.schema("kashcare").rpc("create_tenant", {
    p_name: value.name,
    p_type: value.type,
    p_city: value.city || null,
    p_languages: value.languages,
    p_session_minutes: value.sessionMinutes,
    p_default_fee_paise: rupeesToPaise(value.feeRupees),
    p_full_name: value.fullName,
    p_sees_clients: value.type === "solo" ? true : value.seesClients,
  });

  if (error || !tenantId) {
    logError("onboarding.create_tenant_failed", error);
    return { ok: false, message: userMessage(error, "We couldn't create your practice. Please try again.") };
  }

  logEvent("onboarding.tenant_created", { tenant_id: String(tenantId) });
  redirect("/dashboard");
}
