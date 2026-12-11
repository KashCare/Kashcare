"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { invitableRoles, isRole } from "@/app/lib/permissions";
import { logError, logEvent, userMessage } from "@/app/lib/log";
import { db, PermissionError, requirePermission } from "@/app/lib/server/tenancy";
import { sendEmail } from "@/app/lib/server/email";

export type InviteState = {
  status: "idle" | "error" | "sent";
  message?: string;
  fieldErrors?: { email?: string; roles?: string };
  link?: string;
  delivered?: boolean;
};

const inviteSchema = z.object({
  tenantId: z.uuid(),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address.")),
  roles: z.array(z.string()).min(1, "Choose at least one role."),
});

async function originOf() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function inviteMember(_previous: InviteState, formData: FormData): Promise<InviteState> {
  const parsed = inviteSchema.safeParse({
    tenantId: formData.get("tenantId"),
    email: formData.get("email"),
    roles: formData.getAll("roles"),
  });
  if (!parsed.success) {
    const errors: InviteState["fieldErrors"] = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if ((key === "email" || key === "roles") && !errors[key]) errors[key] = issue.message;
    }
    return { status: "error", message: "Please fix the highlighted fields.", fieldErrors: errors };
  }

  try {
    const { membership } = await requirePermission(parsed.data.tenantId, "invitation", "create", "all");
    const allowed = invitableRoles(membership.roles, membership.tenantType);
    const roles = parsed.data.roles.filter(isRole);
    if (roles.length !== parsed.data.roles.length || roles.some((role) => !allowed.includes(role))) {
      return { status: "error", fieldErrors: { roles: "You can't give one of those roles." } };
    }

    const { data: token, error } = await (await db()).rpc("create_invitation", {
      p_tenant: parsed.data.tenantId,
      p_email: parsed.data.email,
      p_roles: roles,
    });
    if (error || typeof token !== "string") {
      logError("team.invite_failed", error, { tenant_id: parsed.data.tenantId });
      return { status: "error", message: userMessage(error, "We couldn't create the invitation.") };
    }

    const link = `${await originOf()}/invite/${token}`;
    const { delivered } = await sendEmail({
      template: "team_invitation",
      to: parsed.data.email,
      link,
      practiceName: membership.tenantName,
    });
    logEvent("team.invited", { tenant_id: parsed.data.tenantId, count: roles.length });
    revalidatePath("/team");
    return { status: "sent", link, delivered };
  } catch (error) {
    if (error instanceof PermissionError) {
      return { status: "error", message: "Only owners and clinic admins can invite people." };
    }
    logError("team.invite_failed", error);
    return { status: "error", message: "We couldn't create the invitation." };
  }
}

export async function revokeInvitation(tenantId: string, invitationId: string): Promise<{ ok: boolean; message?: string }> {
  const ids = z.object({ tenantId: z.uuid(), invitationId: z.uuid() }).safeParse({ tenantId, invitationId });
  if (!ids.success) return { ok: false, message: "That invitation couldn't be found." };

  try {
    await requirePermission(tenantId, "invitation", "update", "all");
    const { error, count } = await (await db())
      .from("invitations")
      .update({ status: "revoked" }, { count: "exact" })
      .eq("tenant_id", tenantId)
      .eq("id", invitationId)
      .eq("status", "pending");
    if (error || !count) {
      if (error) logError("team.revoke_failed", error, { tenant_id: tenantId });
      return { ok: false, message: userMessage(error, "That invitation is no longer pending.") };
    }
    revalidatePath("/team");
    return { ok: true };
  } catch (error) {
    if (error instanceof PermissionError) return { ok: false, message: "You don't have permission to do that." };
    logError("team.revoke_failed", error);
    return { ok: false, message: "We couldn't cancel the invitation." };
  }
}
