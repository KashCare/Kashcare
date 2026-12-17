import { allows, type AssessmentSummary } from "@kashcare/shared";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router";

import { LoadError } from "@/components/load-error";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { scoringSummary, useLibrary } from "@/lib/assessments";
import { clientWord, usePractice } from "@/lib/me";

/** The scales this practice can use, with where each comes from and its licence position. */
export function AssessmentsPage() {
  const practice = usePractice();
  const library = useLibrary(practice.practiceId);

  if (!allows(practice.roles, "assessment_definition", "read")) {
    return (
      <Card>
        <h1 className="text-[26px] font-semibold text-foreground">Assessments</h1>
        <p className="mt-1.5 text-[15px] text-foreground-2">Your role in this practice doesn&apos;t include the assessment library.</p>
      </Card>
    );
  }

  const scales = library.data?.assessments ?? [];
  const builtIn = scales.filter((scale) => scale.builtIn);
  const own = scales.filter((scale) => !scale.builtIn);

  return (
    <div className="grid gap-5">
      <title>{`Assessments · ${practice.practiceName} | KashCare`}</title>
      <div>
        <h1 className="text-[26px] font-semibold text-foreground">Assessments</h1>
        <p className="mt-1 max-w-2xl text-[15px] text-foreground-2">
          Standard scales, scored by KashCare exactly as their publishers describe. To record a result, open a{" "}
          {clientWord(practice, false).toLowerCase()} and choose <span className="font-semibold">Record an assessment</span>.
        </p>
      </div>

      {library.isPending ? (
        <div className="grid gap-3 md:grid-cols-2" aria-busy="true" aria-label="Loading assessments">
          {[0, 1, 2].map((key) => (
            <div key={key} className="h-36 animate-pulse rounded-lg bg-surface-3" />
          ))}
        </div>
      ) : library.isError ? (
        <LoadError error={library.error} what="the assessment library" onRetry={() => void library.refetch()} />
      ) : (
        <>
          <ScaleList title="KashCare library" scales={builtIn} practiceId={practice.practiceId} />
          {own.length > 0 && <ScaleList title="Your practice's scales" scales={own} practiceId={practice.practiceId} />}
        </>
      )}
    </div>
  );
}

function ScaleList({ title, scales, practiceId }: { title: string; scales: AssessmentSummary[]; practiceId: string }) {
  return (
    <section aria-labelledby={`${title}-heading`} className="grid gap-3">
      <h2 id={`${title}-heading`} className="text-lg font-semibold text-foreground">
        {title}
      </h2>
      <ul className="grid gap-3 md:grid-cols-2">
        {scales.map((scale) => (
          <li key={scale.id}>
            <Link
              to={`/p/${practiceId}/assessments/${scale.id}`}
              className="group flex h-full flex-col gap-3 rounded-lg border border-border bg-surface p-5 shadow-xs transition-colors hover:border-primary-border hover:bg-primary-softer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-heading text-lg font-semibold text-foreground">{scale.shortName}</p>
                  <p className="text-sm text-foreground-2">{scale.name}</p>
                </div>
                <ChevronRight aria-hidden="true" className="mt-1 size-5 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" />
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                {scale.measures && (
                  <>
                    <dt className="text-muted">Measures</dt>
                    <dd className="text-foreground-2">{scale.measures}</dd>
                  </>
                )}
                <dt className="text-muted">Items</dt>
                <dd className="text-foreground-2">{scale.itemCount}</dd>
                <dt className="text-muted">Score</dt>
                <dd className="text-foreground-2">{scoringSummary(scale)}</dd>
              </dl>
              <div className="mt-auto flex flex-wrap gap-2">
                <LicenceBadge reviewed={scale.licenceReviewed} />
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function LicenceBadge({ reviewed }: { reviewed: boolean }) {
  return reviewed ? <Badge tone="success">Licence reviewed</Badge> : <Badge tone="warning">Licence not yet reviewed</Badge>;
}
