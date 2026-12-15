import { unstable_rethrow } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import WorkspaceShell from "../workspace/workspace-shell";
import type { WorkspaceSection } from "../home/workspace-navigation";
import { initialsOf } from "@/app/lib/format";
import { ROLE_LABELS } from "@/app/lib/permissions";
import { getMyName, getPractice } from "@/app/lib/server/practice-data";

/** The workspace frame for pages backed by the practice database. */
export default function PracticeShell({ active, children }: { active: WorkspaceSection; children: ReactNode }) {
  return (
    <WorkspaceShell
      active={active}
      account={
        <Suspense fallback={<span className="ka-topbar__profile" aria-hidden="true" />}>
          <AccountBadge />
        </Suspense>
      }
    >
      {children}
    </WorkspaceShell>
  );
}

async function AccountBadge() {
  const practice = await getPractice().catch((error) => {
    unstable_rethrow(error);
    return null;
  });
  if (!practice) {
    return (
      <Link className="ka-topbar__profile" href="/login">
        <span className="ka-topbar__who">
          <strong>Sign in</strong>
        </span>
      </Link>
    );
  }
  const name = (await getMyName(practice.userId).catch((error) => {
    unstable_rethrow(error);
    return null;
  })) ?? "Your account";
  const role = ROLE_LABELS[practice.roles[0]] ?? "Member";
  return (
    <Link className="ka-topbar__profile" href="/team" aria-label={`${name}, ${role} at ${practice.tenantName}. Open team`}>
      <span className="ka-avatar2 ka-avatar2--primary ka-avatar2--md" aria-hidden="true">
        {initialsOf(name)}
      </span>
      <span className="ka-topbar__who">
        <strong>{name}</strong>
        <small>
          {role} · {practice.tenantName}
        </small>
      </span>
    </Link>
  );
}
