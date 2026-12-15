"use client";

import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { Badge, Button, Card, Dialog, EmptyState, toast, type BadgeTone } from "../ui";
import { Icon } from "../home/icons";
import { episodeStatusAction, saveIntakeAction, updateConcernAction } from "@/app/clients/[id]/episodes/[episodeId]/actions";
import type { FormState } from "@/app/clients/actions";
import { formatDate, formatDateTime } from "@/app/lib/format";
import {
  CONSENT_LABELS,
  EPISODE_STATUS_LABELS,
  type ConsentType,
  type EpisodePageData,
  type EpisodeStatus,
  type IntakeContent,
} from "@/app/lib/practice-types";
import { EMPTY_INTAKE } from "@/app/lib/validation/clients";
import { ActionDialog } from "./action-dialog";
import { EpisodeTabs, NoteList, NotesTab, tabHref } from "./episode-notes";
import { PlanTab } from "./episode-plan";
import { AssessmentsTab } from "./episode-assessments";
import { FormMessage, RadioRow, SelectField, TextAreaField } from "./form-controls";

const EPISODE_TONE: Record<EpisodeStatus, BadgeTone> = { open: "success", on_hold: "warning", closed: "neutral" };

export default function EpisodeView({ data }: { data: EpisodePageData }) {
  const { episode, practice } = data;
  const hidden = { clientId: episode.clientId, episodeId: episode.id };
  const closed = episode.status === "closed";
  const clinician = practice.roles.includes("clinician");
  const others = data.clinicians.filter((c) => c.id !== episode.clinicianId);

  return (
    <div className="ka-container">
      <nav className="ka-breadcrumb" aria-label="Breadcrumb">
        <Link href="/clients">Clients</Link>
        <Icon name="chevron-right" />
        <Link href={`/clients/${episode.clientId}`}>{data.clientName}</Link>
      </nav>

      <header className="ka-client-head ka-client-head--episode">
        <div className="ka-client-head__main">
          <h1>Episode from {formatDate(episode.startDate)}</h1>
          <p className="ka-client-head__meta">
            <span>{data.clientName}</span>
            <span className="ka-num">{data.clientCode}</span>
            <span>Primary clinician: {data.clinicianName ?? "—"}</span>
            {episode.endDate && <span>Ended {formatDate(episode.endDate)}</span>}
          </p>
          <div className="ka-button-row">
            <Badge tone={EPISODE_TONE[episode.status]} dot>
              {EPISODE_STATUS_LABELS[episode.status]}
            </Badge>
          </div>
        </div>
        {!closed && clinician && (
          <div className="ka-button-row ka-client-head__actions">
            {episode.status === "open" ? (
              <ReasonDialog action="hold" label="Put on hold" title="Put this episode on hold?" description="Use this for a planned break. Notes can still be finished." hidden={hidden} />
            ) : (
              <ReasonDialog action="resume" label="Resume" title="Resume this episode?" hidden={hidden} />
            )}
            {data.canTransfer && others.length > 0 && (
              <ActionDialog
                label="Transfer"
                title="Transfer to another clinician"
                description="The new clinician becomes primary for this episode and the client. The handover is recorded in the clinician history."
                action={episodeStatusAction}
                hidden={{ ...hidden, action: "transfer" }}
                submitLabel="Transfer episode"
              >
                {(errors) => (
                  <>
                    <SelectField label="New primary clinician" name="toClinicianId" defaultValue="" error={errors.toClinicianId} required>
                      <option value="" disabled>
                        Choose a clinician
                      </option>
                      {others.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </SelectField>
                    <TextAreaField label="Reason" name="reason" error={errors.reason} hint="Kept in the audit trail and clinician history." maxLength={500} required />
                  </>
                )}
              </ActionDialog>
            )}
            <ActionDialog
              label="Close episode"
              title="Close this episode"
              description="Write the discharge summary for this period of care. Once closed, the episode becomes read-only."
              action={episodeStatusAction}
              hidden={{ ...hidden, action: "close" }}
              submitLabel="Close episode"
              variant="ghost"
              danger
              size="lg"
            >
              {(errors) => <TextAreaField label="Discharge summary" name="summary" rows={7} error={errors.summary} maxLength={10000} required hint="Outcome, reason for closing and any follow-up arranged." />}
            </ActionDialog>
          </div>
        )}
      </header>

      {episode.status === "on_hold" && (
        <p className="ka-banner" role="status">
          <Icon name="clock" /> This episode is on hold.
        </p>
      )}

      <EpisodeTabs data={data} />

      {data.tab === "notes" && <NotesTab data={data} />}
      {data.tab === "plan" && <PlanTab data={data} />}
      {data.tab === "assessments" && <AssessmentsTab data={data} />}
      {data.tab === "overview" && (
      <div className="ka-split ka-split--wide ka-client-layout">
        <div className="ka-stack">
          <ConcernCard data={data} editable={!closed && clinician} />
          {closed && episode.dischargeSummary && (
            <Card title="Discharge summary" padded>
              <p className="ka-prose">{episode.dischargeSummary}</p>
            </Card>
          )}
          <IntakeCard data={data} canWrite={!closed && clinician} />
        </div>

        <div className="ka-stack">
          <Card title="Consent" padded={false}>
            <ul className="ka-list">
              {(Object.keys(CONSENT_LABELS) as ConsentType[]).map((type) => {
                const status = data.consents[type];
                return (
                  <li key={type} className="ka-list-row ka-consent-row">
                    <Icon name="shield" />
                    <span>{CONSENT_LABELS[type]}</span>
                    <Badge tone={status === "granted" ? "success" : status === "revoked" ? "danger" : status === "pending" ? "warning" : "neutral"}>
                      {status === "granted" ? "Granted" : status === "revoked" ? "Revoked" : status === "pending" ? "Pending" : "Not recorded"}
                    </Badge>
                  </li>
                );
              })}
            </ul>
          </Card>

          <Card
            title="Recent notes"
            action={<Link className="ka-link-btn" href={tabHref(data, "notes")}>All notes</Link>}
            padded={false}
          >
            <NoteList data={data} limit={3} />
          </Card>

          <Card title="Clinician history" padded={false}>
            <ol className="ka-list ka-timeline">
              {data.assignments.map((a) => (
                <li key={a.id} className="ka-list-row">
                  <span className={`ka-timeline__dot${a.to ? "" : " is-current"}`} aria-hidden="true" />
                  <span className="ka-min0">
                    <strong>{a.clinicianName ?? "Clinician"}</strong>
                    <span className="ka-row-sub">
                      {formatDate(a.from)} – {a.to ? formatDate(a.to) : "now"}
                      {a.reason ? ` · ${a.reason}` : ""}
                    </span>
                  </span>
                  {!a.to ? <Badge tone="primary">Current</Badge> : <span />}
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
      )}
    </div>
  );
}

function ReasonDialog({
  action,
  label,
  title,
  description,
  hidden,
}: {
  action: "hold" | "resume";
  label: string;
  title: string;
  description?: string;
  hidden: Record<string, string>;
}) {
  return (
    <ActionDialog label={label} title={title} description={description} action={episodeStatusAction} hidden={{ ...hidden, action }} submitLabel={label}>
      {(errors) => <TextAreaField label="Reason" name="reason" error={errors.reason} hint="Kept in the audit trail." maxLength={500} required />}
    </ActionDialog>
  );
}

function ConcernCard({ data, editable }: { data: EpisodePageData; editable: boolean }) {
  const [editing, setEditing] = useState(false);
  const [state, formAction, pending] = useActionState(async (previous: FormState, formData: FormData) => {
    const result = await updateConcernAction(previous, formData);
    if (result.status === "ok") {
      toast(result.message ?? "Saved.");
      setEditing(false);
    }
    return result;
  }, { status: "idle" } as FormState);
  const concern = data.episode.presentingConcern;

  return (
    <Card
      padded
      title="Presenting concern"
      action={editable && !editing ? <Button size="sm" variant="ghost" icon="edit" onClick={() => setEditing(true)}>Edit</Button> : null}
    >
      {editing ? (
        <form action={formAction} className="ka-stack" noValidate>
          <input type="hidden" name="clientId" value={data.episode.clientId} />
          <input type="hidden" name="episodeId" value={data.episode.id} />
          <FormMessage status={state.status} message={state.status === "error" ? state.message : undefined} />
          <TextAreaField label="Presenting concern" name="presentingConcern" defaultValue={concern ?? ""} rows={4} maxLength={2000} error={state.fieldErrors?.presentingConcern} />
          <div className="ka-button-row ka-form-actions">
            <Button type="button" variant="ghost" onClick={() => setEditing(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={pending}>
              Save
            </Button>
          </div>
        </form>
      ) : concern ? (
        <p className="ka-prose">{concern}</p>
      ) : (
        <p className="ka-muted">Not written yet.</p>
      )}
    </Card>
  );
}

/* ---------- Intake ---------- */

const HISTORY_FIELDS: { key: Exclude<keyof IntakeContent, "risk" | "presentingConcerns">; label: string; hint?: string }[] = [
  { key: "onset", label: "Onset and course", hint: "When it started and how it has changed." },
  { key: "psychiatricHistory", label: "Psychiatric history", hint: "Previous diagnoses, treatment, admissions, medication." },
  { key: "medicalHistory", label: "Medical history" },
  { key: "familyHistory", label: "Family history" },
  { key: "socialHistory", label: "Social history", hint: "Living situation, work or study, relationships, substance use." },
];

type Risk = IntakeContent["risk"];
const RISK_QUESTIONS: { key: Exclude<keyof Risk, "notes">; legend: string; options: { value: string; label: string }[] }[] = [
  { key: "suicidalThoughts", legend: "Thoughts of suicide", options: [{ value: "none", label: "None" }, { value: "passive", label: "Passive" }, { value: "active", label: "Active" }, { value: "not_asked", label: "Not asked" }] },
  { key: "planOrIntent", legend: "Plan or intent", options: [{ value: "no", label: "No" }, { value: "yes", label: "Yes" }, { value: "not_asked", label: "Not asked" }] },
  { key: "pastAttempts", legend: "Past attempts", options: [{ value: "no", label: "No" }, { value: "yes", label: "Yes" }, { value: "unknown", label: "Unknown" }] },
  { key: "selfHarm", legend: "Self-harm", options: [{ value: "none", label: "None" }, { value: "past", label: "Past" }, { value: "current", label: "Current" }, { value: "not_asked", label: "Not asked" }] },
  { key: "riskToOthers", legend: "Risk to others", options: [{ value: "no", label: "No" }, { value: "yes", label: "Yes" }, { value: "not_asked", label: "Not asked" }] },
  { key: "safeguardingConcern", legend: "Safeguarding concern", options: [{ value: "no", label: "No" }, { value: "yes", label: "Yes" }] },
  { key: "clinicianJudgement", legend: "Your overall risk judgement", options: [{ value: "low", label: "Low" }, { value: "moderate", label: "Moderate" }, { value: "high", label: "High" }, { value: "not_assessed", label: "Not assessed" }] },
  { key: "safetyPlanDiscussed", legend: "Safety plan discussed", options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }, { value: "not_applicable", label: "Not needed" }] },
];

function optionLabel(key: keyof Risk, value: string) {
  return RISK_QUESTIONS.find((q) => q.key === key)?.options.find((o) => o.value === value)?.label ?? value;
}

function IntakeCard({ data, canWrite }: { data: EpisodePageData; canWrite: boolean }) {
  const intake = data.intake;
  const editable = canWrite && (intake === null || (intake.status === "draft" && intake.isMine));

  if (!intake && !canWrite) {
    return (
      <Card title="Intake">
        <EmptyState icon="notes" title="No intake recorded" />
      </Card>
    );
  }
  if (intake && !editable) return <IntakeReadOnly intake={intake} />;
  return <IntakeForm data={data} />;
}

function IntakeReadOnly({ intake }: { intake: NonNullable<EpisodePageData["intake"]> }) {
  const c = intake.content;
  return (
    <Card
      padded
      title="Intake"
      description={intake.status === "signed" ? `Signed ${formatDateTime(intake.signedAt)}. Signed notes can't be changed.` : "Draft by another clinician."}
      action={<Badge tone={intake.status === "signed" ? "success" : "warning"}>{intake.status === "signed" ? "Signed" : "Draft"}</Badge>}
    >
      <dl className="ka-details ka-details--stacked">
        <div>
          <dt>Presenting concerns</dt>
          <dd className="ka-prose">{c.presentingConcerns || "—"}</dd>
        </div>
        {HISTORY_FIELDS.map((f) => (
          <div key={f.key}>
            <dt>{f.label}</dt>
            <dd className="ka-prose">{c[f.key] || "—"}</dd>
          </div>
        ))}
      </dl>
      <h3 className="ka-subhead">Risk screening</h3>
      <dl className="ka-details">
        {RISK_QUESTIONS.map((q) => (
          <div key={q.key}>
            <dt>{q.legend}</dt>
            <dd>{optionLabel(q.key, c.risk[q.key])}</dd>
          </div>
        ))}
      </dl>
      {c.risk.notes && <p className="ka-prose">{c.risk.notes}</p>}
    </Card>
  );
}

function IntakeForm({ data }: { data: EpisodePageData }) {
  const [content, setContent] = useState<IntakeContent>(data.intake?.content ?? EMPTY_INTAKE);
  const [noteId, setNoteId] = useState<string | null>(data.intake?.id ?? null);
  const [result, setResult] = useState<{ status: "idle" | "error" | "ok"; message?: string; fieldErrors?: Record<string, string> }>({ status: "idle" });
  const [confirmSign, setConfirmSign] = useState(false);
  const [pending, startTransition] = useTransition();
  const errors = result.fieldErrors ?? {};

  const set = <K extends keyof IntakeContent>(key: K, value: IntakeContent[K]) => setContent((current) => ({ ...current, [key]: value }));
  const setRisk = (key: keyof Risk, value: string) => setContent((current) => ({ ...current, risk: { ...current.risk, [key]: value } }));

  const save = (sign: boolean) =>
    startTransition(async () => {
      const response = await saveIntakeAction({ clientId: data.episode.clientId, episodeId: data.episode.id, noteId, content, sign });
      if (response.noteId) setNoteId(response.noteId);
      setResult(response);
      setConfirmSign(false);
      if (response.status === "ok" && response.message) toast(response.message);
    });

  return (
    <Card
      padded
      title="Intake"
      description="Only you can edit this draft. Once signed it's locked; later changes go in a new note."
      action={<Badge tone="warning">{noteId ? "Draft" : "Not started"}</Badge>}
    >
      <form
        className="ka-stack ka-intake"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          save(false);
        }}
      >
        <FormMessage status={result.status === "error" ? "error" : "idle"} message={result.message} />
        <TextAreaField
          label="Presenting concerns"
          rows={4}
          value={content.presentingConcerns}
          onChange={(event) => set("presentingConcerns", event.target.value)}
          error={errors.presentingConcerns}
          maxLength={5000}
          required
        />
        {HISTORY_FIELDS.map((f) => (
          <TextAreaField
            key={f.key}
            label={f.label}
            hint={f.hint}
            value={content[f.key]}
            onChange={(event) => set(f.key, event.target.value)}
            error={errors[f.key]}
            maxLength={5000}
            optional
          />
        ))}

        <fieldset className="ka-fieldset ka-risk">
          <legend>Risk screening</legend>
          <p className="ka-row-sub">{"Record what was asked and said. KashCare doesn't score or interpret these answers."}</p>
          {RISK_QUESTIONS.map((q) => (
            <RadioRow key={q.key} legend={q.legend} name={`risk-${q.key}`} options={q.options} value={content.risk[q.key]} onChange={(value) => setRisk(q.key, value)} />
          ))}
          <TextAreaField label="Risk notes" value={content.risk.notes} onChange={(event) => setRisk("notes", event.target.value)} error={errors["risk.notes"]} maxLength={5000} optional />
        </fieldset>

        <div className="ka-button-row ka-form-actions ka-intake__actions">
          <Button type="submit" variant="secondary" loading={pending && !confirmSign}>
            Save draft
          </Button>
          <Button type="button" variant="primary" icon="lock" disabled={pending} onClick={() => setConfirmSign(true)}>
            Sign and lock
          </Button>
        </div>
      </form>

      <Dialog
        open={confirmSign}
        onClose={() => setConfirmSign(false)}
        title="Sign this intake?"
        description="Signing records your name and the time, and locks the intake. You won't be able to edit it afterwards."
        footer={
          <div className="ka-button-row ka-form-actions">
            <Button variant="ghost" onClick={() => setConfirmSign(false)} disabled={pending}>
              Keep editing
            </Button>
            <Button variant="primary" icon="lock" loading={pending} onClick={() => save(true)}>
              Sign and lock
            </Button>
          </div>
        }
      />
    </Card>
  );
}
