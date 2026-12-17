import { ArrowLeft, ExternalLink } from "lucide-react";
import { Link, useParams } from "react-router";

import { LoadError } from "@/components/load-error";
import { Alert } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { SCORE_DISCLAIMER, scoringSummary, useAssessment } from "@/lib/assessments";
import { usePractice } from "@/lib/me";
import { LicenceBadge } from "./assessments";

/** One scale in full: what it measures, how it is scored, its items, and where it comes from. */
export function AssessmentDetailPage() {
  const practice = usePractice();
  const { assessmentId = "" } = useParams();
  const scale = useAssessment(practice.practiceId, assessmentId);
  const back = (
    <Link
      to={`/p/${practice.practiceId}/assessments`}
      className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline"
    >
      <ArrowLeft aria-hidden="true" className="size-4" /> Assessments
    </Link>
  );

  if (scale.isPending) return <div className="h-64 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label="Loading assessment" />;
  if (scale.isError) {
    return (
      <div className="grid gap-4">
        {back}
        <LoadError error={scale.error} what="this assessment" onRetry={() => void scale.refetch()} />
      </div>
    );
  }

  const a = scale.data;
  const reversed = new Set(a.reverseItems);
  const flagged = new Map(a.flagItems.map((flag) => [flag.item, flag.atLeast]));

  return (
    <div className="grid gap-5">
      <title>{`${a.shortName} · Assessments | KashCare`}</title>
      {back}
      <div>
        <h1 className="text-[26px] font-semibold text-foreground">{a.name}</h1>
        <p className="mt-1 text-[15px] text-foreground-2">
          {a.shortName}
          {a.measures ? ` · ${a.measures}` : ""} · version {a.version}
        </p>
      </div>

      <Card className="grid gap-4">
        <h2 className="text-lg font-semibold text-foreground">How it is scored</h2>
        {a.description && <p className="text-[15px] text-foreground-2">{a.description}</p>}
        <dl className="grid gap-x-6 gap-y-2 text-[15px] sm:grid-cols-[auto_1fr]">
          <dt className="text-muted">Total</dt>
          <dd className="text-foreground">{scoringSummary(a)}</dd>
          <dt className="text-muted">Answers</dt>
          <dd className="text-foreground">{a.options.map((option) => `${option.label} (${option.value})`).join(", ")}</dd>
          {a.reverseItems.length > 0 && (
            <>
              <dt className="text-muted">Reverse-scored items</dt>
              <dd className="text-foreground">
                {a.reverseItems.join(", ")}: these count from the other end of the scale.
              </dd>
            </>
          )}
        </dl>
        {a.bands.length > 0 ? (
          <div>
            <h3 className="text-sm font-semibold text-foreground">Severity bands published with the scale</h3>
            <table className="mt-2 w-full max-w-sm text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="py-1.5 pr-4">Total</th>
                  <th scope="col" className="py-1.5">Band</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {a.bands.map((band) => (
                  <tr key={band.label}>
                    <td className="py-1.5 pr-4 tabular-nums text-foreground-2">
                      {band.min} to {band.max}
                    </td>
                    <td className="py-1.5 text-foreground">{band.label}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-[15px] text-foreground-2">The publisher gives no cut-off scores, so KashCare shows the total only.</p>
        )}
        <p className="text-sm text-muted">{SCORE_DISCLAIMER}</p>
      </Card>

      <Card className="grid gap-4">
        <h2 className="text-lg font-semibold text-foreground">Instructions and items</h2>
        {a.stem && <p className="text-[15px] text-foreground">{a.stem}</p>}
        <ol className="grid gap-2">
          {a.items.map((item, index) => {
            const number = index + 1;
            return (
              <li key={item.id} className="flex gap-3 text-[15px]">
                <span className="w-6 shrink-0 text-right tabular-nums text-muted">{number}.</span>
                <span className="text-foreground">
                  {item.text}
                  {(reversed.has(number) || flagged.has(number)) && (
                    <span className="mt-0.5 block text-xs text-muted">
                      {[
                        reversed.has(number) ? "Reverse-scored" : null,
                        flagged.has(number) ? `Shown to the clinician when the answer scores ${flagged.get(number)} or more` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
      </Card>

      <Card className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-foreground">Source and licence</h2>
          <LicenceBadge reviewed={a.licenceReviewed} />
        </div>
        {a.sourceCitation && <p className="text-[15px] text-foreground-2">{a.sourceCitation}</p>}
        {a.sourceUrl && (
          <a
            href={a.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline"
          >
            Publisher&apos;s page <ExternalLink aria-hidden="true" className="size-3.5" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        )}
        {a.licenceNote && (
          <Alert tone={a.licenceReviewed ? "info" : "warning"}>
            <p>{a.licenceNote}</p>
            <p className="mt-1 text-xs">This is the publisher&apos;s stated position, not legal advice.</p>
          </Alert>
        )}
      </Card>
    </div>
  );
}
