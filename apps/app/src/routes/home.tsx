import { meResponseSchema, ROLE_LABELS, type Membership } from "@kashcare/shared";
import { useQuery } from "@tanstack/react-query";
import { Building2, GraduationCap, UserRound } from "lucide-react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ApiRequestError } from "@/lib/api";
import { useApi } from "@/lib/services";

const PRACTICE_TYPE: Record<Membership["practiceType"], { label: string; Icon: typeof UserRound }> = {
  solo: { label: "Solo practice", Icon: UserRound },
  clinic: { label: "Clinic", Icon: Building2 },
  campus: { label: "Campus counselling", Icon: GraduationCap },
};

export function HomePage() {
  const api = useApi();
  const me = useQuery({
    queryKey: ["me"],
    queryFn: ({ signal }) => api.get("v1/me", meResponseSchema, { signal }),
  });

  return (
    <div className="grid gap-6">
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
        <Alert tone="danger" className="flex flex-wrap items-center justify-between gap-3">
          <span>{me.error instanceof ApiRequestError ? me.error.message : "We couldn't load your practices."}</span>
          <Button variant="secondary" size="sm" onClick={() => void me.refetch()}>
            Try again
          </Button>
        </Alert>
      ) : me.data.memberships.length === 0 ? (
        <Card>
          <h2 className="text-lg font-semibold text-foreground">You&apos;re not part of a practice yet</h2>
          <p className="mt-1.5 text-[15px] text-foreground-2">
            When a practice invites you, or you set up your own practice, it will appear here.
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
  const type = PRACTICE_TYPE[membership.practiceType];
  return (
    <Card className="flex gap-4">
      <span className="grid size-11 shrink-0 place-items-center rounded-md bg-primary-soft text-primary">
        <type.Icon aria-hidden="true" className="size-5" />
      </span>
      <div className="min-w-0">
        <h2 className="truncate text-lg font-semibold text-foreground">{membership.practiceName}</h2>
        <p className="text-sm text-foreground-2">
          {type.label}
          {membership.isDemo ? " · Demo practice (fictional data)" : ""}
        </p>
        <p className="mt-2 flex flex-wrap gap-1.5">
          {membership.roles.map((role) => (
            <span key={role} className="rounded-full bg-surface-3 px-2.5 py-0.5 text-xs font-semibold text-foreground-2">
              {ROLE_LABELS[role]}
            </span>
          ))}
        </p>
      </div>
    </Card>
  );
}
