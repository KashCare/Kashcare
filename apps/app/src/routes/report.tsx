import { allows, assessmentReportResponseSchema, type AssessmentDetail } from "@kashcare/shared";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Printer } from "lucide-react";
import { Link, useParams } from "react-router";

import { useAuth } from "@/auth/auth";
import { ScoreChart } from "@/components/assessments/score-chart";
import { BrandMark } from "@/components/brand";
import { LoadError } from "@/components/load-error";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SCORE_DISCLAIMER, flagNotice, groupByScale, useAssessmentsById } from "@/lib/assessments";
import { formatFullDateTime } from "@/lib/format";
import { clientWord, usePractice } from "@/lib/me";
import { useApi } from "@/lib/services";

/**
 * A client's assessment results laid out for printing or "Save as PDF" in
 * the browser. Nothing is generated or stored on a server; opening the
 * report is recorded in the audit trail as an export.
 */
export function ReportPage() {
  const practice = usePractice();
  const api = useApi();
  const { state } = useAuth();
  const { clientId = "" } = useParams();
  const allowed = allows(practice.roles, "assessment_result", "read", "team");
  const report = useQuery({
    queryKey: ["assessment-report", practice.practiceId, clientId],
    queryFn: ({ signal }) =>
      api.get(`v1/practices/${practice.practiceId}/clients/${clientId}/assessment-report`, assessmentReportResponseSchema, { signal }),
    enabled: allowed,
    gcTime: 0,
    staleTime: Infinity,
  });
  const results = report.data?.results ?? [];
  const scales = useAssessmentsById(practice.practiceId, [...new Set(results.map((r) => r.assessmentId))]);
  const wordOne = clientWord(practice, false);
  const back = (
    <Link
      to={`/p/${practice.practiceId}/clients/${clientId}`}
      className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline print:hidden"
    >
      <ArrowLeft aria-hidden="true" className="size-4" /> Back to the record
    </Link>
  );

  if (!allowed) {
    return (
      <Card>
        <h1 className="text-[26px] font-semibold text-foreground">Assessment report</h1>
        <p className="mt-1.5 text-[15px] text-foreground-2">Assessment reports are for the {wordOne.toLowerCase()}&apos;s clinicians only.</p>
      </Card>
    );
  }
  if (report.isPending) return <div className="h-64 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label="Loading the report" />;
  if (report.isError) {
    return (
      <div className="grid gap-4">
        {back}
        <LoadError error={report.error} what="the report" onRetry={() => void report.refetch()} />
      </div>
    );
  }

  const { client, practiceName, generatedAt } = report.data;
  const preparedBy = state.status === "signed_in" ? state.session.email : null;
  const groups = groupByScale(results);

  return (
    <div className="grid gap-5 print:gap-4 print:text-black">
      <title>{`Assessment report · ${client.name} | KashCare`}</title>
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        {back}
        <Button type="button" onClick={() => window.print()}>
          <Printer aria-hidden="true" /> Print or save as PDF
        </Button>
      </div>

      <article className="grid gap-6 rounded-lg border border-border bg-surface p-6 sm:p-8 print:border-0 print:p-0 print:shadow-none">
        <header className="grid gap-4 border-b border-border pb-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <BrandMark />
            <p className="rounded-sm border border-danger-border px-2 py-1 text-xs font-semibold uppercase tracking-wide text-danger">
              Confidential health information
            </p>
          </div>
          <div>
            <h1 className="text-[26px] font-semibold text-foreground">Assessment report</h1>
            <p className="text-[15px] text-foreground-2">{practiceName}</p>
          </div>
          <dl className="grid gap-x-6 gap-y-1 text-[15px] sm:grid-cols-[auto_1fr]">
            <dt className="text-muted">{wordOne}</dt>
            <dd className="text-foreground">
              {client.name} ({client.code})
            </dd>
            <dt className="text-muted">Clinician</dt>
            <dd className="text-foreground">{client.clinicianName ?? "Not assigned"}</dd>
            <dt className="text-muted">Prepared</dt>
            <dd className="text-foreground">
              {formatFullDateTime(generatedAt)}
              {preparedBy ? ` by ${preparedBy}` : ""}
            </dd>
          </dl>
        </header>

        {groups.length === 0 ? (
          <p className="text-[15px] text-foreground-2">No assessment results recorded yet.</p>
        ) : (
          groups.map((group) => {
            const scale: AssessmentDetail | undefined = scales.get(group.results[0].assessmentId);
            const newestFirst = [...group.results].reverse();
            return (
              <section key={group.code} className="grid gap-3 break-inside-avoid" aria-labelledby={`report-${group.code}`}>
                <div>
                  <h2 id={`report-${group.code}`} className="text-lg font-semibold text-foreground">
                    {group.name} ({group.shortName})
                  </h2>
                  <p className="text-sm text-foreground-2">
                    Total {group.minScore} to {group.maxScore}.{" "}
                    {scale && scale.bands.length === 0 ? "The publisher gives no cut-off scores, so only totals are shown." : "Bands are those published with the scale."}
                  </p>
                </div>
                {group.results.length > 1 && <ScoreChart label={group.shortName} minScore={group.minScore} maxScore={group.maxScore} results={group.results} />}
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase tracking-wide text-muted">
                    <tr>
                      <th scope="col" className="py-2 pr-3">Date</th>
                      <th scope="col" className="py-2 pr-3">Total</th>
                      <th scope="col" className="py-2 pr-3">Band</th>
                      <th scope="col" className="py-2 pr-3">How</th>
                      <th scope="col" className="py-2">Clinician</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {newestFirst.map((result) => (
                      <tr key={result.id}>
                        <td className="py-2 pr-3 text-foreground-2">{formatFullDateTime(result.administeredAt)}</td>
                        <td className="py-2 pr-3 font-semibold tabular-nums text-foreground">
                          {result.totalScore} of {result.maxScore}
                        </td>
                        <td className="py-2 pr-3 text-foreground-2">{result.severityBand ?? "Total only"}</td>
                        <td className="py-2 pr-3 text-foreground-2">{result.viaLink ? "Completed by the client (link)" : "In session"}</td>
                        <td className="py-2 text-foreground-2">{result.administeredByName ?? "Unknown"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {newestFirst.flatMap((result) =>
                  flagNotice(scale, result).map((flag) => (
                    <p key={`${result.id}-${flag.item}`} className="rounded-sm border border-warning-border bg-warning-bg px-3 py-2 text-sm text-warning">
                      {formatFullDateTime(result.administeredAt)}: item {flag.item}
                      {flag.text ? ` (“${flag.text}”)` : ""} was answered “{flag.label}”.
                    </p>
                  ))
                )}
                {scale?.sourceCitation && <p className="text-xs text-muted">Source: {scale.sourceCitation}</p>}
              </section>
            );
          })
        )}

        <footer className="border-t border-border pt-4 text-xs text-muted">
          <p>{SCORE_DISCLAIMER} Scores are calculated by KashCare from the answers recorded, using each scale&apos;s published scoring.</p>
        </footer>
      </article>
    </div>
  );
}
