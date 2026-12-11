"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { logError, logEvent, userMessage } from "@/app/lib/log";
import { db, TENANCY_ENABLED } from "@/app/lib/server/tenancy";

export type AcceptState = { message?: string };

export async function acceptInvitation(_previous: AcceptState, formData: FormData): Promise<AcceptState> {
  if (!TENANCY_ENABLED) return { message: "Invitations need the practice database, which isn't connected yet." };

  const parsed = z
    .object({
      token: z.string().regex(/^[a-f0-9]{64}$/),
      fullName: z.string().trim().max(120).optional(),
    })
    .safeParse({ token: formData.get("token"), fullName: formData.get("fullName") || undefined });
  if (!parsed.success) return { message: userMessage({ message: "invitation_invalid" }) };

  // The database checks the token, its expiry and that it was sent to the
  // signed-in user's email, and creates the membership in one transaction.
  const { data: tenantId, error } = await (await db()).rpc("accept_invitation", {
    p_token: parsed.data.token,
    p_full_name: parsed.data.fullName ?? null,
  });
  if (error || !tenantId) {
    logError("team.accept_failed", error);
    return { message: userMessage(error) };
  }
  logEvent("team.invitation_accepted", { tenant_id: String(tenantId) });
  redirect("/dashboard");
}
