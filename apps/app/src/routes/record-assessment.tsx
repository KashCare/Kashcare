import { allows, assessmentResultSchema, type AssessmentDetail, type AssessmentResult, type ClientEpisode } from "@kashcare/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useParams, useSearchParams } from "react-router";
import { z } from "zod";

import { LoadError } from "@/components/load-error";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { ApiRequestError } from "@/lib/api";
import { SCORE_DISCLAIMER, flagNotice, queryKeys, scoringSummary, useAssessment, useClient, useLibrary } from "@/lib/assessments";
import { formatDate } from "@/lib/format";
import { clientWord, usePractice } from "@/lib/me";
import { useApi } from "@/lib/services";

const eligible = (episodes: ClientEpisode[]) => episodes.filter((episode) => episode.canOpen && episode.status !== "closed");
const episodeLabel = (episode: ClientEpisode) =>
  `Episode from ${formatDate(episode.startDate)}${episode.status === "on_hold" ? " (on hold)" : ""}`;

/**
 * Records a result in session: choose a scale, answer every item, save. The
 * database scores it; this page shows what the database recorded.
 */
export function RecordAssessmentPage() {
  const practice = usePractice();
  const { clientId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const scaleId = params.get("scale");
  const client = useClient(practice.practiceId, clientId);
  const clientPath = `/p/${practice.practiceId}/clients/${clientId}`;
  const wordOne = clientWord(practice, false).toLowerCase();

  const back = (
    <Link to={clientPath} className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline">
      <ArrowLeft aria-hidden="true" className="size-4" /> {client.data?.client.name ?? `Back to ${wordOne}`}
    </Link>
  );

  if (!allows(practice.roles, "assessment_result", "create", "team")) {
    return (
      <div className="grid gap-4">
        {back}
        <Card>
          <h1 className="text-[26px] font-semibold text-foreground">Record an assessment</h1>
          <p className="mt-1.5 text-[15px] text-foreground-2">Only clinicians record assessment results.</p>
        </Card>
      </div>
    );
  }
  if (client.isPending) return <div className="h-64 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label="Loading" />;
  if (client.isError) {
    return (
      <div className="grid gap-4">
        {back}
        <LoadError error={client.error} what={`this ${wordOne}`} onRetry={() => void client.refetch()} />
      </div>
    );
  }

  const episodes = eligible(client.data.episodes);

  return (
    <div className="grid gap-5">
      <title>{`Record an assessment · ${client.data.client.name} | KashCare`}</title>
      {back}
      <div>
        <h1 className="text-[26px] font-semibold text-foreground">Record an assessment</h1>
        <p className="mt-1 text-[15px] text-foreground-2">{client.data.client.name}</p>
      </div>
      {episodes.length === 0 ? (
        <Card>
          <p className="text-[15px] text-foreground-2">
            Results are recorded on an open episode, and this {wordOne} has no open episode you&apos;re assigned to.
          </p>
        </Card>
      ) : scaleId === null ? (
        <ChooseScale onChoose={(id) => setParams({ scale: id })} />
      ) : (
        <ScaleForm
          key={scaleId}
          scaleId={scaleId}
          clientId={clientId}
          clientPath={clientPath}
          episodes={episodes}
          onChangeScale={() => setParams({})}
        />
      )}
    </div>
  );
}

function ChooseScale({ onChoose }: { onChoose: (id: string) => void }) {
  const practice = usePractice();
  const library = useLibrary(practice.practiceId);
  if (library.isPending) return <div className="h-40 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label="Loading assessments" />;
  if (library.isError) return <LoadError error={library.error} what="the assessment library" onRetry={() => void library.refetch()} />;
  return (
    <section aria-labelledby="choose-heading" className="grid gap-3">
      <h2 id="choose-heading" className="text-lg font-semibold text-foreground">
        Choose a scale
      </h2>
      <ul className="grid gap-2">
        {library.data.assessments.map((scale) => (
          <li key={scale.id}>
            <button
              type="button"
              onClick={() => onChoose(scale.id)}
              className="flex w-full items-center justify-between gap-3 rounded-md border border-border bg-surface p-4 text-left transition-colors hover:border-primary-border hover:bg-primary-softer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <span className="min-w-0">
                <span className="block font-semibold text-foreground">
                  {scale.shortName} <span className="font-normal text-foreground-2">· {scale.name}</span>
                </span>
                <span className="block text-sm text-foreground-2">
                  {scale.itemCount} items · {scoringSummary(scale)}
                </span>
              </span>
              <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-muted" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

type ScaleFormProps = {
  scaleId: string;
  clientId: string;
  clientPath: string;
  episodes: ClientEpisode[];
  onChangeScale: () => void;
};

function ScaleForm({ scaleId, clientId, clientPath, episodes, onChangeScale }: ScaleFormProps) {
  const practice = usePractice();
  const scale = useAssessment(practice.practiceId, scaleId);
  const [saved, setSaved] = useState<AssessmentResult | null>(null);
  const [attempt, setAttempt] = useState(0);

  if (scale.isPending) return <div className="h-64 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label="Loading the scale" />;
  if (scale.isError) return <LoadError error={scale.error} what="this scale" onRetry={() => void scale.refetch()} />;
  if (saved) {
    return (
      <SavedResult
        result={saved}
        scale={scale.data}
        clientPath={clientPath}
        onAnother={() => {
          setSaved(null);
          setAttempt((n) => n + 1);
          onChangeScale();
        }}
      />
    );
  }
  return (
    <AnswerForm
      key={attempt}
      scale={scale.data}
      clientId={clientId}
      episodes={episodes}
      onChangeScale={onChangeScale}
      onSaved={setSaved}
    />
  );
}

function answersSchema(count: number) {
  return z.object({
    episodeId: z.string().min(1, "Choose the episode this result belongs to."),
    answers: z.array(z.string().nullable()).length(count).superRefine((answers, ctx) => {
      answers.forEach((answer, index) => {
        if (answer === null || answer === "") ctx.addIssue({ code: "custom", path: [index], message: "Choose an answer." });
      });
    }),
  });
}

type AnswerValues = { episodeId: string; answers: (string | null)[] };

function AnswerForm({
  scale,
  clientId,
  episodes,
  onChangeScale,
  onSaved,
}: {
  scale: AssessmentDetail;
  clientId: string;
  episodes: ClientEpisode[];
  onChangeScale: () => void;
  onSaved: (result: AssessmentResult) => void;
}) {
  const practice = usePractice();
  const api = useApi();
  const queryClient = useQueryClient();
  const schema = useMemo(() => answersSchema(scale.items.length), [scale.items.length]);
  const form = useForm<AnswerValues>({
    resolver: zodResolver(schema),
    defaultValues: { episodeId: episodes.length === 1 ? episodes[0].id : "", answers: scale.items.map(() => null) },
    shouldFocusError: true,
  });
  const errors = form.formState.errors;
  const missing = (errors.answers && Array.isArray(errors.answers) ? errors.answers : [])
    .map((error, index) => (error ? index + 1 : null))
    .filter((n): n is number => n !== null);

  const save = useMutation({
    mutationFn: (values: AnswerValues) =>
      api.post(
        `v1/practices/${practice.practiceId}/clients/${clientId}/assessment-results`,
        { episodeId: values.episodeId, assessmentId: scale.id, answers: values.answers.map(Number) },
        assessmentResultSchema
      ),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.results(practice.practiceId, clientId) });
      if (result) onSaved(result);
    },
  });

  return (
    <form noValidate className="grid gap-5" onSubmit={form.handleSubmit((values) => save.mutate(values))} aria-describedby="scale-stem">
      <Card className="grid gap-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-heading text-xl font-semibold text-foreground">{scale.shortName}</h2>
            <p className="text-sm text-foreground-2">{scale.name}</p>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={onChangeScale}>
            Choose another scale
          </Button>
        </div>
        {scale.stem && (
          <p id="scale-stem" className="text-[15px] text-foreground">
            {scale.stem}
          </p>
        )}
        {episodes.length > 1 ? (
          <div className="grid gap-2 sm:max-w-sm">
            <Label htmlFor="episode">Episode</Label>
            <Select
              id="episode"
              aria-invalid={errors.episodeId ? true : undefined}
              aria-describedby={errors.episodeId ? "episode-error" : undefined}
              {...form.register("episodeId")}
            >
              <option value="">Choose an episode</option>
              {episodes.map((episode) => (
                <option key={episode.id} value={episode.id}>
                  {episodeLabel(episode)}
                </option>
              ))}
            </Select>
            {errors.episodeId && (
              <p id="episode-error" className="text-sm text-danger">
                {errors.episodeId.message}
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm text-foreground-2">{episodeLabel(episodes[0])}</p>
        )}
      </Card>

      {missing.length > 0 && (
        <Alert tone="danger">
          Answer every item before saving. {missing.length === 1 ? `Item ${missing[0]} is` : `Items ${missing.join(", ")} are`} not answered yet.
        </Alert>
      )}

      <ol className="grid gap-3">
        {scale.items.map((item, index) => {
          const error = Array.isArray(errors.answers) ? errors.answers[index] : undefined;
          const name = `answers.${index}` as const;
          return (
            <li key={item.id}>
              <fieldset
                className={`rounded-lg border bg-surface p-4 ${error ? "border-danger-border" : "border-border"}`}
                aria-describedby={error ? `item-${index}-error` : undefined}
              >
                <legend className="sr-only">
                  Item {index + 1}: {item.text}
                </legend>
                <p className="flex gap-2 text-[15px] text-foreground" aria-hidden="true">
                  <span className="tabular-nums text-muted">{index + 1}.</span>
                  <span>{item.text}</span>
                </p>
                <div className="mt-3 grid gap-2 sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
                  {scale.options.map((option) => (
                    <label
                      key={option.value}
                      className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-sm border border-border px-3 py-2 text-sm text-foreground-2 has-checked:border-primary has-checked:bg-primary-soft has-checked:font-semibold has-checked:text-foreground has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary"
                    >
                      <input type="radio" value={String(option.value)} className="size-4 accent-primary" {...form.register(name)} />
                      {option.label}
                    </label>
                  ))}
                </div>
                {error && (
                  <p id={`item-${index}-error`} className="mt-2 text-sm text-danger">
                    {error.message}
                  </p>
                )}
              </fieldset>
            </li>
          );
        })}
      </ol>

      {save.isError && (
        <Alert tone="danger">{save.error instanceof ApiRequestError ? save.error.message : "We couldn't save the result. Try again."}</Alert>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save result"}
        </Button>
        <p className="text-sm text-muted">KashCare scores the answers when you save. Results can&apos;t be edited afterwards.</p>
      </div>
    </form>
  );
}

function SavedResult({
  result,
  scale,
  clientPath,
  onAnother,
}: {
  result: AssessmentResult;
  scale: AssessmentDetail;
  clientPath: string;
  onAnother: () => void;
}) {
  const flags = flagNotice(scale, result);
  return (
    <Card className="grid gap-4" aria-live="polite">
      <div className="flex items-center gap-2 text-success">
        <CheckCircle2 aria-hidden="true" className="size-5" />
        <h2 className="text-lg font-semibold">Result saved</h2>
      </div>
      <dl className="grid gap-x-6 gap-y-2 text-[15px] sm:grid-cols-[auto_1fr]">
        <dt className="text-muted">Scale</dt>
        <dd className="text-foreground">{result.shortName}</dd>
        <dt className="text-muted">Total</dt>
        <dd className="font-semibold tabular-nums text-foreground">
          {result.totalScore} of {result.maxScore}
        </dd>
        <dt className="text-muted">Band</dt>
        <dd className="text-foreground">
          {result.severityBand ?? "None: the publisher gives no cut-off scores for this scale, so only the total is shown."}
        </dd>
      </dl>
      {flags.map((flag) => (
        <Alert key={flag.item} tone="warning">
          Item {flag.item}
          {flag.text ? ` (“${flag.text}”)` : ""} was answered “{flag.label}”.
        </Alert>
      ))}
      <p className="text-sm text-muted">{SCORE_DISCLAIMER}</p>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link to={clientPath}>Back to the record</Link>
        </Button>
        <Button type="button" variant="secondary" onClick={onAnother}>
          Record another
        </Button>
      </div>
    </Card>
  );
}
