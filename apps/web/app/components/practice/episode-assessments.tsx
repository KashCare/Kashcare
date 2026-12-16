"use client";

import { useMemo, useState, useTransition } from "react";
import { Badge, Button, Card, Dialog, EmptyState, toast } from "../ui";
import { Disclaimer, ScoreTrendChart } from "../assessments/shared";
import { recordAssessmentAction, removeAssessmentAction } from "@/app/clients/[id]/episodes/[episodeId]/assessment-actions";
import { formatDate, formatDateTime } from "@/app/lib/format";
import { scales, type ScaleId } from "@/app/lib/assessments";
import type { AssessmentDefinition, AssessmentResult, EpisodePageData } from "@/app/lib/practice-types";
import { ActionDialog } from "./action-dialog";
import { FormMessage, RadioRow, TextAreaField } from "./form-controls";

const shortName = (code: string) => code.toUpperCase().replace(/(\D)(\d)/, "$1-$2");
const hasChart = (code: string): code is ScaleId => code in scales;

export function AssessmentsTab({ data }: { data: EpisodePageData }) {
  const { results, definitions } = data.assessments ?? { results: [], definitions: [] };
  const canWrite = data.practice.roles.includes("clinician") && data.episode.status !== "closed";
  const used = definitions.filter((d) => results.some((r) => r.assessmentId === d.id));

  return (
    <div className="ka-stack">
      <Card
        title="Assessments"
        description="Scored by KashCare using each scale's published bands. Scores support clinical judgement; they are not a diagnosis."
        action={
          canWrite ? (
            <span className="ka-button-row">
              {definitions.map((d) => (
                <RecordButton key={d.id} data={data} definition={d} />
              ))}
            </span>
          ) : null
        }
        padded={results.length === 0 ? false : undefined}
      >
        {results.length === 0 && (
          <EmptyState icon="chart" title="No results yet" description={canWrite ? "Record a PHQ-9 or GAD-7 with your client to start tracking change over time." : undefined} />
        )}
      </Card>

      {used.map((definition) => (
        <ScaleCard key={definition.id} data={data} definition={definition} results={results.filter((r) => r.assessmentId === definition.id)} />
      ))}
      {results.length > 0 && <Disclaimer />}
    </div>
  );
}

function ScaleCard({ data, definition, results }: { data: EpisodePageData; definition: AssessmentDefinition; results: AssessmentResult[] }) {
  const latest = results[0];
  const first = results[results.length - 1];
  const points = [...results].reverse().map((r) => ({ date: r.administeredAt, score: r.totalScore }));
  const change = results.length > 1 ? latest.totalScore - first.totalScore : null;

  return (
    <Card
      title={`${shortName(definition.code)} · ${definition.name}`}
      description={
        <>
          Latest {latest.totalScore}/{latest.maxScore}
          {latest.severityBand ? ` (${latest.severityBand})` : ""} on {formatDate(latest.administeredAt)}
          {change !== null && ` · ${change === 0 ? "no change" : `${change > 0 ? "+" : ""}${change}`} since ${formatDate(first.administeredAt)}`}
        </>
      }
      padded={false}
    >
      {hasChart(definition.code) && points.length > 1 && (
        <div className="ka-card__body">
          <ScoreTrendChart points={points} scaleId={definition.code} />
        </div>
      )}
      <div className="ka-table-wrap">
        <table className="ka-dtable">
          <caption className="ka-sr-only">{shortName(definition.code)} results, newest first</caption>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col" className="is-num">Score</th>
              <th scope="col">Band</th>
              <th scope="col" className="is-hide-sm">Recorded by</th>
              <th scope="col" className="is-actions">
                <span className="ka-sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {results.map((r) => (
              <tr key={r.id}>
                <td>{formatDateTime(r.administeredAt)}</td>
                <td className="is-num ka-num">
                  {r.totalScore}
                  <span className="ka-muted">/{r.maxScore}</span>
                </td>
                <td>{r.severityBand ? <Badge>{r.severityBand}</Badge> : "—"}</td>
                <td className="is-hide-sm">{r.administeredByName ?? "—"}</td>
                <td className="is-actions">
                  <span className="ka-button-row">
                    <AnswersButton definition={definition} result={r} />
                    {r.administeredBy === data.practice.userId && (
                      <ActionDialog
                        label="Remove"
                        title="Remove this result?"
                        description="Use this only for a result entered in error. It stays in the audit trail."
                        action={removeAssessmentAction}
                        hidden={{ clientId: data.episode.clientId, episodeId: data.episode.id, resultId: r.id }}
                        submitLabel="Remove result"
                        variant="ghost"
                        danger
                      >
                        {(errors) => <TextAreaField label="Reason" name="reason" error={errors.reason} maxLength={500} required />}
                      </ActionDialog>
                    )}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function AnswersButton({ definition, result }: { definition: AssessmentDefinition; result: AssessmentResult }) {
  const [open, setOpen] = useState(false);
  const label = (value: number) => definition.options.find((o) => o.value === value)?.label ?? String(value);
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        Answers
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`${shortName(definition.code)} answers`} description={formatDateTime(result.administeredAt)} size="lg">
        <ol className="ka-answers">
          {definition.items.map((item, index) => (
            <li key={item.id}>
              <span>{item.text}</span>
              <strong>
                {label(result.answers[index])} <span className="ka-muted">({result.answers[index]})</span>
              </strong>
            </li>
          ))}
        </ol>
        <p className="ka-row-sub">
          Total {result.totalScore}/{result.maxScore}
          {result.severityBand ? ` · ${result.severityBand}` : ""}
        </p>
      </Dialog>
    </>
  );
}

function RecordButton({ data, definition }: { data: EpisodePageData; definition: AssessmentDefinition }) {
  const [open, setOpen] = useState(false);
  const [answers, setAnswers] = useState<(number | null)[]>(() => definition.items.map(() => null));
  const [error, setError] = useState<string | undefined>();
  const [pending, startTransition] = useTransition();
  const answered = answers.filter((a) => a !== null).length;
  const options = useMemo(() => definition.options.map((o) => ({ value: String(o.value), label: o.label })), [definition.options]);

  const reset = () => {
    setAnswers(definition.items.map(() => null));
    setError(undefined);
  };
  const save = () =>
    startTransition(async () => {
      const result = await recordAssessmentAction({ clientId: data.episode.clientId, episodeId: data.episode.id, assessmentId: definition.id, answers });
      if (result.status === "ok") {
        toast(result.message ?? "Saved.");
        setOpen(false);
        reset();
      } else setError(result.message);
    });

  return (
    <>
      <Button size="sm" variant="secondary" icon="plus" onClick={() => setOpen(true)}>
        {shortName(definition.code)}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Record ${shortName(definition.code)}`}
        description={definition.stem ?? undefined}
        size="lg"
        footer={
          <div className="ka-button-row ka-form-actions">
            <span className="ka-row-sub ka-answered" aria-live="polite">
              {answered} of {definition.items.length} answered
            </span>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button variant="primary" onClick={save} loading={pending} disabled={answered < definition.items.length}>
              Save result
            </Button>
          </div>
        }
      >
        <div className="ka-stack ka-scale-form">
          <FormMessage status={error ? "error" : "idle"} message={error} />
          {definition.items.map((item, index) => (
            <RadioRow
              key={item.id}
              legend={`${index + 1}. ${item.text}`}
              name={`${definition.code}-${item.id}`}
              options={options}
              value={answers[index] === null ? "" : String(answers[index])}
              onChange={(value) => setAnswers((current) => current.map((a, i) => (i === index ? Number(value) : a)))}
            />
          ))}
        </div>
      </Dialog>
    </>
  );
}
