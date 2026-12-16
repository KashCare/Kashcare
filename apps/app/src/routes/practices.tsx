import { ROLE_LABELS, type Membership } from "@kashcare/shared";
import { Building2, ChevronRight, GraduationCap, UserRound } from "lucide-react";
import { Link, Navigate } from "react-router";

import { Card } from "@/components/ui/card";
import { LoadError } from "@/components/load-error";
import { PRACTICE_TYPE_LABELS, useMe } from "@/lib/me";

const ICON: Record<Membership["practiceType"], typeof UserRound> = { solo: UserRound, clinic: Building2, campus: GraduationCap };

/** The user's practices. With exactly one, go straight into it. */
export function PracticesPage() {
  const me = useMe();
  return (
    <div className="grid gap-6">
      <title>Practices | KashCare</title>
      <div>
        <h1 className="text-[26px] font-semibold text-foreground">Your practices</h1>
        <p className="mt-1 text-[15px] text-foreground-2">The practices you work in, and your role in each.</p>
      </div>

      {me.isPending ? (
        <div className="grid gap-4 sm:grid-cols-2" aria-busy="true" aria-label="Loading your practices">
          {[0, 1].map((key) => (
            <div key={key} className="h-28 animate-pulse rounded-lg bg-surface-3" />
          ))}
        </div>
      ) : me.isError ? (
        <LoadError error={me.error} what="your practices" onRetry={() => void me.refetch()} />
      ) : me.data.memberships.length === 1 ? (
        <Navigate to={`/p/${me.data.memberships[0].practiceId}/clients`} replace />
      ) : me.data.memberships.length === 0 ? (
        <Card>
          <h2 className="text-lg font-semibold text-foreground">You&apos;re not part of a practice yet</h2>
          <p className="mt-1.5 text-[15px] text-foreground-2">
            When a practice invites you, or you set up your own practice in KashCare, it will appear here.
          </p>
        </Card>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {me.data.memberships.map((membership) => (
            <li key={membership.practiceId}>
              <PracticeCard membership={membership} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PracticeCard({ membership }: { membership: Membership }) {
  const Icon = ICON[membership.practiceType];
  return (
    <Link
      to={`/p/${membership.practiceId}/clients`}
      className="group flex gap-4 rounded-lg border border-border bg-surface p-6 shadow-xs transition-colors hover:border-primary-border"
    >
      <span className="grid size-11 shrink-0 place-items-center rounded-md bg-primary-soft text-primary">
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-heading text-lg font-semibold text-foreground">{membership.practiceName}</span>
        <span className="block text-sm text-foreground-2">
          {PRACTICE_TYPE_LABELS[membership.practiceType]}
          {membership.isDemo ? " · Demo practice (fictional data)" : ""}
        </span>
        <span className="mt-2 flex flex-wrap gap-1.5">
          {membership.roles.map((role) => (
            <span key={role} className="rounded-full bg-surface-3 px-2.5 py-0.5 text-xs font-semibold text-foreground-2">
              {ROLE_LABELS[role]}
            </span>
          ))}
        </span>
      </span>
      <ChevronRight aria-hidden="true" className="size-5 self-center text-muted transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}
