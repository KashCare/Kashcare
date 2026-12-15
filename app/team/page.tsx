import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import WorkspaceShell from "../components/workspace/workspace-shell";
import PracticeShell from "../components/practice/practice-shell";
import { Button, Card, EmptyState, PageHeader, Skeleton } from "../components/ui";
import { allows, invitableRoles, isRole, type Role } from "@/app/lib/permissions";
import { logError } from "@/app/lib/log";
import { db, getSessionContext, TENANCY_ENABLED } from "@/app/lib/server/tenancy";
import TeamManager, { type TeamInvitation, type TeamMember } from "./team-manager";

export const metadata = { title: "Team · KashCare" };

export default function TeamPage() {
  const Shell = TENANCY_ENABLED ? PracticeShell : WorkspaceShell;
  return (
    <Shell active="team">
      <div className="ka-container">
        <PageHeader
          title="Team"
          description="Who works in this practice and what they can see. Clinical records are only ever visible to a client's care team."
        />
        <Suspense fallback={<Card><Skeleton lines={4} label="Loading team" /></Card>}>
          <TeamContent />
        </Suspense>
      </div>
    </Shell>
  );
}

type MemberRow = { id: string; user_id: string; roles: string[] | string; status: string; profile: { full_name: string } | null };
type InvitationRow = { id: string; email: string; roles: string[] | string; expires_at: string };

const toRoles = (value: string[] | string): Role[] =>
  (Array.isArray(value) ? value : value.replace(/[{}]/g, "").split(",")).filter(isRole);

async function TeamContent() {
  if (!TENANCY_ENABLED) {
    return (
      <Card>
        <EmptyState
          icon="team"
          title="Team management needs the practice database"
          description="You're using the demo workspace, which keeps sample data in this browser only. Once the KashCare database is connected, owners and clinic admins can invite colleagues here."
        />
      </Card>
    );
  }

  const context = await getSessionContext().catch((error) => {

    unstable_rethrow(error);
    logError("team.context_failed", error);
    return null;
  });
  if (!context) {
    return (
      <Card>
        <EmptyState icon="lock" title="Sign in to see your team" action={<Button href="/login?next=/team" variant="primary">Sign in</Button>} />
      </Card>
    );
  }

  const membership = context.memberships[0];
  if (!membership) {
    return (
      <Card>
        <EmptyState
          icon="team"
          title="You're not part of a practice yet"
          description="Set up your own practice, or ask a colleague to invite you."
          action={<Button href="/onboarding" variant="primary">Set up a practice</Button>}
        />
      </Card>
    );
  }

  const canManage = allows(membership.roles, "invitation", "create", "all");
  const kashcare = await db();
  const [members, invitations] = await Promise.all([
    kashcare
      .from("tenant_memberships")
      .select("id, user_id, roles, status, profile:profiles(full_name)")
      .eq("tenant_id", membership.tenantId)
      .neq("status", "removed")
      .order("created_at")
      .returns<MemberRow[]>(),
    canManage
      ? kashcare
          .from("invitations")
          .select("id, email, roles, expires_at")
          .eq("tenant_id", membership.tenantId)
          .eq("status", "pending")
          .gt("expires_at", new Date().toISOString())
          .order("created_at", { ascending: false })
          .returns<InvitationRow[]>()
      : Promise.resolve({ data: [] as InvitationRow[], error: null }),
  ]);

  if (members.error || invitations.error) {
    logError("team.load_failed", members.error ?? invitations.error, { tenant_id: membership.tenantId });
    return (
      <Card>
        <EmptyState icon="alert" title="We couldn't load your team" description="Please refresh the page. If it keeps happening, contact support." />
      </Card>
    );
  }

  const teamMembers: TeamMember[] = (members.data ?? []).map((row) => ({
    id: row.id,
    name: row.profile?.full_name || "Unnamed member",
    roles: toRoles(row.roles),
    status: row.status,
    isYou: row.user_id === context.userId,
  }));
  const pending: TeamInvitation[] = (invitations.data ?? []).map((row) => ({
    id: row.id,
    email: row.email,
    roles: toRoles(row.roles),
    expiresAt: row.expires_at,
  }));

  return (
    <TeamManager
      tenantId={membership.tenantId}
      practiceName={membership.tenantName}
      canManage={canManage}
      invitableRoles={invitableRoles(membership.roles, membership.tenantType)}
      members={teamMembers}
      invitations={pending}
    />
  );
}
