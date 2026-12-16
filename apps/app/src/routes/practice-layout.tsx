import { Link, Outlet, useParams } from "react-router";

import { LoadError } from "@/components/load-error";
import { Card } from "@/components/ui/card";
import { useMe } from "@/lib/me";

/**
 * Pages inside one practice (/p/:practiceId/...). The practice must be one of
 * the user's own; anything else looks the same as a practice that doesn't
 * exist. The API and the database check again on every request.
 */
export function PracticeLayout() {
  const { practiceId } = useParams();
  const me = useMe();
  if (me.isPending) return <div className="h-40 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label="Loading" />;
  if (me.isError) return <LoadError error={me.error} what="this practice" onRetry={() => void me.refetch()} />;
  const practice = me.data.memberships.find((m) => m.practiceId === practiceId);
  if (!practice) {
    return (
      <Card>
        <title>Practice not found | KashCare</title>
        <h1 className="text-[26px] font-semibold text-foreground">Practice not found</h1>
        <p className="mt-1.5 text-[15px] text-foreground-2">
          You don&apos;t have access to that practice, or it doesn&apos;t exist.{" "}
          <Link to="/" className="font-semibold text-primary underline-offset-4 hover:underline">
            Go to your practices
          </Link>
        </p>
      </Card>
    );
  }
  return <Outlet context={{ practice }} />;
}
