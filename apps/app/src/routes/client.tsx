import { allows, type AssessmentDetail, type AssessmentResult, type ClientEpisode } from "@kashcare/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ClipboardList, Info, Printer } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useParams } from "react-router";
import { z } from "zod";

import { useAuth } from "@/auth/auth";
import { LinksCard, SendLinkButton, useClientLinks } from "@/components/assessments/links";
import { InvoicesSection } from "@/components/billing/client-invoices";
import { SharedResourcesSection } from "@/components/resources/client-shares";
import { MessagesSection } from "@/components/messages/client-messages";
import { ScoreChart } from "@/components/assessments/score-chart";
import { LoadError } from "@/components/load-error";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiRequestError } from "@/lib/api";
import {
  SCORE_DISCLAIMER,
  flagNotice,
  groupByScale,
  optionLabel,
  queryKeys,
  useAssessmentsById,
  useClient,
  useClientResults,
} from "@/lib/assessments";
import { formatDate, formatDateTime } from "@/lib/format";
import { clientWord, usePractice } from "@/lib/me";
import { useApi } from "@/lib/services";

const EPISODE_STATUS: Record<ClientEpisode["status"], { label: string; tone: "success" | "warning" | "neutral" }> = {
  open: { label: "Open", tone: "success" },
  on_hold: { label: "On hold", tone: "warning" },
  closed: { label: "Closed", tone: "neutral" },
};

const CLIENT_STATUS = { active: "Active", discharged: "Discharged", archived: "Archived" } as const;

/** One client: their episodes and, for their clinicians, assessment results over time. */
export function ClientPage() {
  const practice = usePractice();
  const { clientId = "" } = useParams();
  const client = useClient(practice.practiceId, clientId);
  const canReadResults = allows(practice.roles, "assessment_result", "read", "team");
  const canRecord = allows(practice.roles, "assessment_result", "create", "team");
  const word = clientWord(practice);
  const wordOne = clientWord(practice, false).toLowerCase();

  const back = (
    <Link
      to={`/p/${practice.practiceId}/clients`}
      className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline"
    >
      <ArrowLeft aria-hidden="true" className="size-4" /> {word}
    </Link>
  );

  if (client.isPending) return <div className="h-64 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label={`Loading ${wordOne}`} />;
  if (client.isError) {
    return (
      <div className="grid gap-4">
        {back}
        <LoadError error={client.error} what={`this ${wordOne}`} onRetry={() => void client.refetch()} />
      </div>
    );
  }

  const { client: person, episodes } = client.data;
  const openEpisodes = episodes.filter((episode) => episode.canOpen && episode.status !== "closed");

  return (
    <div className="grid gap-5">
      <title>{`${person.name} · ${practice.practiceName} | KashCare`}</title>
      {back}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-semibold text-foreground">{person.name}</h1>
          <p className="mt-1 text-[15px] text-foreground-2">
            {person.code} · {person.clinicianName ?? "No clinician assigned"}
          </p>
        </div>
        <Badge tone={person.status === "active" ? "success" : "neutral"}>{CLIENT_STATUS[person.status]}</Badge>
      </div>

      <Card className="grid gap-3">
        <h2 className="text-lg font-semibold text-foreground">Episodes</h2>
        {episodes.length === 0 ? (
          <p className="text-[15px] text-foreground-2">No episodes yet. Episodes are opened in the KashCare web app for now.</p>
        ) : (
          <ul className="divide-y divide-border">
            {episodes.map((episode) => (
              <li key={episode.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                <div>
                  <p className="text-[15px] font-semibold text-foreground">
                    {formatDate(episode.startDate)}
                    {episode.endDate ? ` to ${formatDate(episode.endDate)}` : " onwards"}
                  </p>
                  <p className="text-sm text-foreground-2">{episode.clinicianName ?? "No clinician assigned"}</p>
                </div>
                <Badge tone={EPISODE_STATUS[episode.status].tone}>{EPISODE_STATUS[episode.status].label}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {allows(practice.roles, "billing", "read", "team") && <InvoicesSection clientId={person.id} />}

      {canReadResults ? (
        <ResultsSection clientId={person.id} clientName={person.name} episodes={canRecord ? openEpisodes : []} />
      ) : (
        <Card>
          <h2 className="text-lg font-semibold text-foreground">Assessments</h2>
          <p className="mt-1.5 text-[15px] text-foreground-2">Assessment results are visible to the {wordOne}&apos;s clinicians only.</p>
        </Card>
      )}

      {allows(practice.roles, "resource_share", "read", "team") && <SharedResourcesSection clientId={person.id} clientName={person.name} />}

      {allows(practice.roles, "contact_preferences", "read", "team") && <MessagesSection clientId={person.id} clientName={person.name} />}
    </div>
  );
}

function ResultsSection({ clientId, clientName, episodes }: { clientId: string; clientName: string; episodes: ClientEpisode[] }) {
  const practice = usePractice();
  const canRecord = episodes.length > 0;
  const results = useClientResults(practice.practiceId, clientId, true);
  const links = useClientLinks(practice.practiceId, clientId);
  const list = results.data?.results ?? [];
  const scales = useAssessmentsById(practice.practiceId, [...new Set(list.map((r) => r.assessmentId))]);
  const groups = groupByScale(list);

  return (
    <section aria-labelledby="results-heading" className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="results-heading" className="text-lg font-semibold text-foreground">
          Assessments
        </h2>
        <div className="flex flex-wrap gap-2">
          {list.length > 0 && (
            <Button asChild variant="ghost" size="sm">
              <Link to={`/p/${practice.practiceId}/clients/${clientId}/report`}>
                <Printer aria-hidden="true" /> Print report
              </Link>
            </Button>
          )}
          {canRecord && <SendLinkButton clientId={clientId} clientName={clientName} episodes={episodes} />}
          {canRecord && (
            <Button asChild size="sm">
              <Link to={`/p/${practice.practiceId}/clients/${clientId}/assessments/new`}>
                <ClipboardList aria-hidden="true" /> Record an assessment
              </Link>
            </Button>
          )}
        </div>
      </div>

      <LinksCard clientId={clientId} links={links.data?.links ?? []} />

      {results.isPending ? (
        <div className="h-40 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label="Loading assessment results" />
      ) : results.isError ? (
        <LoadError error={results.error} what="assessment results" onRetry={() => void results.refetch()} />
      ) : list.length === 0 ? (
        <Card>
          <p className="text-[15px] text-foreground-2">
            No results yet.{" "}
            {canRecord ? "Record one in session, or send the client a link." : "Results are recorded on an open episode you're assigned to."}
          </p>
        </Card>
      ) : (
        <>
          {groups.map((group) => (
            <Card key={group.code} className="grid gap-4">
              <div>
                <h3 className="font-heading text-lg font-semibold text-foreground">{group.shortName}</h3>
                <p className="text-sm text-foreground-2">{group.name}</p>
              </div>
              <ScoreChart label={group.shortName} minScore={group.minScore} maxScore={group.maxScore} results={group.results} />
              <ResultTable results={[...group.results].reverse()} scale={scales.get(group.results[0].assessmentId)} clientId={clientId} />
            </Card>
          ))}
          <p className="flex items-center gap-1.5 text-sm text-muted">
            <Info aria-hidden="true" className="size-4" /> {SCORE_DISCLAIMER}
          </p>
        </>
      )}
    </section>
  );
}

function ResultTable({ results, scale, clientId }: { results: AssessmentResult[]; scale: AssessmentDetail | undefined; clientId: string }) {
  const { state } = useAuth();
  const userId = state.status === "signed_in" ? state.session.userId : null;
  return (
    <ul className="divide-y divide-border border-t border-border">
      {results.map((result) => {
        const flags = flagNotice(scale, result);
        return (
          <li key={result.id} className="grid gap-2 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <p className="text-[15px] text-foreground">
                <span className="font-semibold tabular-nums">
                  {result.totalScore} of {result.maxScore}
                </span>
                <span className="text-foreground-2"> · {result.severityBand ?? "Total only"}</span>
                {result.viaLink && (
                  <Badge tone="primary" className="ml-2 align-middle">
                    Completed by the client
                  </Badge>
                )}
              </p>
              <p className="text-sm text-foreground-2">
                {formatDateTime(result.administeredAt)} · {result.viaLink ? "link sent by " : ""}
                {result.administeredByName ?? "Unknown clinician"}
              </p>
            </div>
            {flags.map((flag) => (
              <Alert key={flag.item} tone="warning">
                Item {flag.item}
                {flag.text ? ` (“${flag.text}”)` : ""} was answered “{flag.label}”.
              </Alert>
            ))}
            <details className="group text-sm">
              <summary className="w-fit cursor-pointer font-semibold text-primary underline-offset-4 hover:underline">Answers</summary>
              {scale ? (
                <ol className="mt-2 grid gap-1">
                  {scale.items.map((item, index) => (
                    <li key={item.id} className="grid grid-cols-[1.75rem_1fr_auto] gap-2">
                      <span className="text-right tabular-nums text-muted">{index + 1}.</span>
                      <span className="text-foreground-2">{item.text}</span>
                      <span className="text-right font-semibold text-foreground">{optionLabel(scale, result.answers[index])}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="mt-2 text-foreground-2">Loading the scale…</p>
              )}
              {result.administeredById !== null && result.administeredById === userId && (
                <RemoveResult result={result} clientId={clientId} />
              )}
            </details>
          </li>
        );
      })}
    </ul>
  );
}

// The same rule as the API's removeAssessmentRequestSchema, with messages for people.
const removeSchema = z.object({
  reason: z.string().trim().min(3, "Give a short reason (at least 3 characters).").max(500, "Keep it under 500 characters."),
});

/** Results can't be edited. One entered in error is removed, with a reason, by the clinician who recorded it. */
function RemoveResult({ result, clientId }: { result: AssessmentResult; clientId: string }) {
  const practice = usePractice();
  const api = useApi();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const form = useForm<z.infer<typeof removeSchema>>({ resolver: zodResolver(removeSchema), defaultValues: { reason: "" } });
  const remove = useMutation({
    mutationFn: (reason: string) =>
      api.post(`v1/practices/${practice.practiceId}/clients/${clientId}/assessment-results/${result.id}/remove`, { reason }),
    onSuccess: async () => {
      setOpen(false);
      await queryClient.invalidateQueries({ queryKey: queryKeys.results(practice.practiceId, clientId) });
    },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          form.reset();
          remove.reset();
        }
      }}
    >
      <Button type="button" variant="ghost" size="sm" className="mt-2 text-danger hover:text-danger" onClick={() => setOpen(true)}>
        Remove this result
      </Button>
      <DialogContent
        title="Remove this result?"
        description={`${result.shortName}, ${formatDateTime(result.administeredAt)}. Results can't be edited; remove one entered in error and record it again. The removal and your reason are kept in the audit log.`}
      >
        <form className="mt-4 grid gap-4" noValidate onSubmit={form.handleSubmit((values) => remove.mutate(values.reason))}>
          <div className="grid gap-2">
            <Label htmlFor="remove-reason">Reason</Label>
            <Input
              id="remove-reason"
              autoComplete="off"
              maxLength={500}
              aria-invalid={form.formState.errors.reason ? true : undefined}
              aria-describedby={form.formState.errors.reason ? "remove-reason-error" : undefined}
              {...form.register("reason")}
            />
            {form.formState.errors.reason && (
              <p id="remove-reason-error" className="text-sm text-danger">
                {form.formState.errors.reason.message}
              </p>
            )}
          </div>
          {remove.isError && (
            <Alert tone="danger">{remove.error instanceof ApiRequestError ? remove.error.message : "We couldn't remove the result. Try again."}</Alert>
          )}
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="secondary">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={remove.isPending} className="bg-danger hover:bg-danger/90">
              {remove.isPending ? "Removing…" : "Remove result"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
