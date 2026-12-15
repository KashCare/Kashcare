import "server-only";

import { unstable_rethrow } from "next/navigation";

import { Button, Card, EmptyState } from "../ui";
import { logError } from "@/app/lib/log";
import { getPractice } from "@/app/lib/server/practice-data";
import type { PracticeContext } from "@/app/lib/practice-types";

/**
 * Resolves the signed-in user's practice, or the screen to show instead
 * (signed out, or not yet part of a practice).
 */
export async function resolvePractice(next: string): Promise<{ practice: PracticeContext } | { fallback: React.ReactElement }> {
  const practice = await getPractice().catch((error) => {
    unstable_rethrow(error);
    logError("practice.context_failed", error);
    return null;
  });
  if (practice) return { practice };
  return {
    fallback: (
      <div className="ka-container">
        <Card>
          <EmptyState
            icon="lock"
            title="Sign in to your practice"
            description="If you've signed in and still see this, you may not belong to a practice yet."
            action={
              <span className="ka-button-row">
                <Button href={`/login?next=${encodeURIComponent(next)}`} variant="primary">
                  Sign in
                </Button>
                <Button href="/onboarding" variant="secondary">
                  Set up a practice
                </Button>
              </span>
            }
          />
        </Card>
      </div>
    ),
  };
}

/** Shown when a load fails; the error itself is logged without PHI. */
export function LoadFailed({ what }: { what: string }) {
  return (
    <div className="ka-container">
      <Card>
        <EmptyState icon="alert" title={`We couldn't load ${what}`} description="Please refresh the page. If it keeps happening, contact support." />
      </Card>
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="ka-container" aria-busy="true">
      <div className="ka-skeleton-block" style={{ height: 64 }} />
      <div className="ka-grid-2">
        <div className="ka-skeleton-block" style={{ height: 260 }} />
        <div className="ka-skeleton-block" style={{ height: 260 }} />
      </div>
    </div>
  );
}

/**
 * Same screen whether the record doesn't exist or belongs to someone else's
 * care team, so the page never confirms that a record exists.
 */
export function NoAccess({ what }: { what: "client" | "episode" }) {
  return (
    <div className="ka-container">
      <Card>
        <EmptyState
          icon="lock"
          title={`This ${what} isn't available`}
          description={`It may not exist, or it's only visible to the ${what === "client" ? "client's" : "episode's"} care team. Every access is recorded in the audit trail.`}
          action={
            <Button href="/clients" variant="secondary">
              Back to clients
            </Button>
          }
        />
      </Card>
    </div>
  );
}
