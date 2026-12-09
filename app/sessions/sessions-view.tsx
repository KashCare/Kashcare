"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import WorkspaceShell from "../components/workspace/workspace-shell";
import { Icon } from "../components/home/icons";
import { BandChip, useScoredSubmissions } from "../components/assessments/shared";
import { Avatar, Badge, Button, Card, Dialog, EmptyState, PageHeader, Progress, StatCard, Tabs, toast } from "../components/ui";
import { scales } from "../lib/assessments";
import { DEMO_TODAY, clientById, formatDate, formatTime, type Session, type SoapNote } from "../lib/demo-data";
import { demoActions, selectRole, useDemoStore } from "../lib/demo-store";
import { addDays, fmt, sessionStatusLabel, sessionStatusTone, useAssignments, useGoals, useNotes, useSessions, weekStartOf } from "../lib/practice";

type Filter = "to-write" | "upcoming" | "all";

const soapFields: { key: keyof Pick<SoapNote, "subjective" | "objective" | "assessment" | "plan">; label: string; hint: string }[] = [
  { key: "subjective", label: "Subjective", hint: "What the client reported: mood, events since last session, their words." },
  { key: "objective", label: "Objective", hint: "What you observed: affect, engagement, scores from today's measures." },
  { key: "assessment", label: "Assessment", hint: "Your clinical impression and progress towards goals." },
  { key: "plan", label: "Plan", hint: "Next steps, homework, referrals and when you'll next review." },
];

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

const blankNote: SoapNote = { subjective: "", objective: "", assessment: "", plan: "", signed: false, updatedAt: "" };

function noteState(session: Session, note: SoapNote | undefined) {
  if (note?.signed) return { label: "Signed", tone: "success" as const };
  if (note) return { label: "Draft", tone: "warning" as const };
  if (session.status === "completed") return { label: "Note due", tone: "danger" as const };
  return { label: sessionStatusLabel[session.status], tone: sessionStatusTone[session.status] };
}

export default function SessionsView() {
  const searchParams = useSearchParams();
  const role = useDemoStore(selectRole) ?? "individual";
  const sessions = useSessions();
  const notes = useNotes();
  const requested = searchParams.get("session");
  const [filter, setFilter] = useState<Filter>("to-write");
  const [selectedId, setSelectedId] = useState<string | null>(requested);

  const toWrite = sessions.filter((session) => session.status === "completed" && !notes[session.id]?.signed);
  const upcoming = sessions.filter((session) => session.status === "scheduled" && session.date >= DEMO_TODAY);
  const visible = (filter === "to-write" ? toWrite : filter === "upcoming" ? upcoming : sessions.slice().reverse());
  const selected = sessions.find((session) => session.id === selectedId) ?? (requested ? undefined : visible[0]);

  const weekStart = weekStartOf(DEMO_TODAY);
  const thisWeek = sessions.filter((session) => session.date >= weekStart && session.date <= addDays(weekStart, 6) && session.status !== "cancelled");
  const last30 = sessions.filter((session) => session.date >= addDays(DEMO_TODAY, -30) && session.date < DEMO_TODAY && session.status !== "scheduled");
  const attended = last30.filter((session) => session.status === "completed").length;
  const nextSession = upcoming[0];

  return (
    <WorkspaceShell active="sessions">
      <div className="ka-container">
        <PageHeader
          title="Sessions & notes"
          description={`${toWrite.length} note${toWrite.length === 1 ? "" : "s"} to finish · notes are private to the treating therapist`}
          actions={<Button href="/calendar" variant="primary" icon="calendar">Open schedule</Button>}
        />

        <div className="ka-stats">
          <StatCard label="Sessions this week" value={thisWeek.length} icon="calendar" hint={`${thisWeek.filter((s) => s.status === "completed").length} done`} />
          <StatCard label="Notes to finish" value={toWrite.length} icon="notes" deltaTone={toWrite.length ? "negative" : "positive"} delta={toWrite.length ? "Action needed" : "All caught up"} />
          <StatCard label="Attendance, 30 days" value={last30.length ? `${Math.round((attended / last30.length) * 100)}%` : "—"} icon="check" hint={`${attended} of ${last30.length} sessions`} />
          <StatCard
            label="Next session"
            value={nextSession ? formatTime(nextSession.start) : "—"}
            icon="clock"
            hint={nextSession ? `${clientById(nextSession.clientId)?.name} · ${nextSession.date === DEMO_TODAY ? "today" : fmt(nextSession.date, { weekday: "short", day: "numeric" })}` : "Nothing booked"}
          />
        </div>

        {role === "clinic" ? (
          <p className="ka-notice"><Icon name="lock" /> Admin view: you see attendance only. Each therapist&apos;s session notes stay private to them.</p>
        ) : null}

        <div className="ka-split">
          <Card className="ka-session-list">
            <div className="ka-card__toolbar">
              <Tabs
                idPrefix="session-filter"
                label="Filter sessions"
                variant="pill"
                value={filter}
                onChange={setFilter}
                items={[
                  { id: "to-write", label: "To write", count: toWrite.length },
                  { id: "upcoming", label: "Upcoming", count: upcoming.length },
                  { id: "all", label: "All" },
                ]}
              />
            </div>
            <div role="tabpanel" id="session-filter-panel" aria-labelledby={`session-filter-tab-${filter}`}>
              {visible.length === 0 ? (
                <EmptyState icon="check" title="All notes are signed" description="Completed sessions will show here until their note is signed." />
              ) : (
                <ul className="ka-list">
                  {visible.map((session) => {
                    const client = clientById(session.clientId);
                    const state = noteState(session, notes[session.id]);
                    return (
                      <li key={session.id}>
                        <button
                          type="button"
                          className="ka-row-btn"
                          aria-current={selected?.id === session.id ? "true" : undefined}
                          onClick={() => {
                            setSelectedId(session.id);
                            if (window.matchMedia("(max-width: 1000px)").matches) {
                              window.requestAnimationFrame(() => document.getElementById("note-editor")?.scrollIntoView({ behavior: "smooth", block: "start" }));
                            }
                          }}
                        >
                          <Avatar initials={client?.initials ?? "?"} size="sm" tone="neutral" />
                          <span>
                            <span className="ka-row-title">{client?.name}</span>
                            <span className="ka-row-sub">{fmt(session.date, { weekday: "short", day: "numeric", month: "short" })} · {formatTime(session.start)} · {session.type}</span>
                          </span>
                          <Badge tone={state.tone}>{state.label}</Badge>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </Card>

          {selected ? (
            role === "clinic" ? (
              <Card padded>
                <EmptyState icon="lock" title="Notes are private" description="Only the treating therapist can read and sign session notes." />
              </Card>
            ) : (
              <NoteEditor key={selected.id} session={selected} saved={notes[selected.id]} />
            )
          ) : (
            <Card padded>
              <EmptyState icon="notes" title="Pick a session" description="Choose a session on the left to write or review its note." />
            </Card>
          )}
        </div>
      </div>
    </WorkspaceShell>
  );
}

function NoteEditor({ session, saved }: { session: Session; saved?: SoapNote }) {
  const client = clientById(session.clientId);
  const submissions = useScoredSubmissions();
  const goals = useGoals(session.clientId);
  const assignments = useAssignments().filter((item) => item.clientId === session.clientId);
  const [draft, setDraft] = useState<SoapNote>(saved ?? blankNote);
  const [saving, setSaving] = useState(false);
  const [confirmSign, setConfirmSign] = useState(false);
  const [lastSaved, setLastSaved] = useState(saved?.updatedAt ?? "");
  const locked = draft.signed;
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved ?? blankNote);
  const filled = soapFields.filter((field) => draft[field.key].trim().length > 0).length;
  const latestScores = Object.keys(scales)
    .map((scaleId) => submissions.find((item) => item.clientId === session.clientId && item.scaleId === scaleId))
    .filter((item) => item !== undefined);

  const persist = (signed: boolean) => {
    setSaving(true);
    window.setTimeout(() => {
      const updatedAt = new Date().toISOString();
      const note = { ...draft, signed, updatedAt };
      demoActions.saveNote(session.id, note);
      setDraft(note);
      setLastSaved(updatedAt);
      setSaving(false);
      setConfirmSign(false);
      toast(signed ? "Note signed and locked" : "Draft saved");
    }, 450);
  };

  const state = noteState(session, saved);

  return (
    <Card className="ka-note" id="note-editor">
      <header className="ka-note__head">
        <Avatar initials={client?.initials ?? "?"} size="lg" />
        <div>
          <h2>{client?.name}</h2>
          <p>
            {fmt(session.date, { weekday: "long", day: "numeric", month: "long" })} · {formatTime(session.start)} · {session.minutes} min ·{" "}
            <Icon name={session.mode === "Online" ? "video" : "pin"} /> {session.mode}
          </p>
        </div>
        <div className="ka-note__head-actions">
          <Badge tone={state.tone} dot>{state.label}</Badge>
          <Button size="sm" variant="ghost" href={`/clients?client=${session.clientId}`}>Profile</Button>
        </div>
      </header>

      {session.status === "scheduled" && (
        <p className="ka-note__banner">
          <Icon name="clock" /> This session hasn&apos;t happened yet. You can prepare notes now and finish them afterwards.
          <Button size="sm" onClick={() => { demoActions.setSessionStatus(session.id, "completed"); toast("Marked as completed"); }}>Mark completed</Button>
        </p>
      )}

      <details className="ka-disclosure">
        <summary>
          <Icon name="chart" /> Client context
          <span className="ka-muted ka-small">{plural(latestScores.length, "measure")} · {plural(goals.length, "goal")} · {plural(assignments.filter((a) => a.status === "assigned").length, "open worksheet")}</span>
        </summary>
        <div className="ka-context">
          <div>
            <h3>Latest scores</h3>
            {latestScores.length ? (
              <ul className="ka-list ka-context__list">
                {latestScores.map((item) => (
                  <li key={item.id}>
                    <span>{scales[item.scaleId].shortName} <small className="ka-muted">{formatDate(item.completedOn)}</small></span>
                    <BandChip band={item.band} score={item.score} max={scales[item.scaleId].maxScore} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ka-muted ka-small">No measures yet.</p>
            )}
          </div>
          <div>
            <h3>Treatment goals</h3>
            {goals.length ? (
              <ul className="ka-list ka-context__list">
                {goals.map((goal) => (
                  <li key={goal.id}>
                    <span>{goal.title}</span>
                    <Progress value={goal.progress} label={`${goal.title}: ${goal.progress}%`} tone={goal.status === "needs-attention" ? "warning" : "primary"} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ka-muted ka-small">No goals set.</p>
            )}
          </div>
        </div>
      </details>

      <form
        className="ka-note__form"
        onSubmit={(event) => {
          event.preventDefault();
          persist(false);
        }}
      >
        <div className="ka-note__template">
          <strong>SOAP note</strong>
          <span className="ka-muted ka-small" aria-live="polite">{filled} of 4 sections</span>
        </div>
        {soapFields.map((field) => (
          <label className="ka-field" key={field.key}>
            <span>{field.label}</span>
            <small className="ka-field__hint">{field.hint}</small>
            <textarea
              rows={3}
              value={draft[field.key]}
              readOnly={locked}
              aria-readonly={locked}
              onChange={(event) => setDraft({ ...draft, [field.key]: event.target.value })}
            />
          </label>
        ))}

        <footer className="ka-note__foot">
          <span className="ka-muted ka-small">
            {locked ? <><Icon name="lock" /> Signed {lastSaved && `on ${fmt(lastSaved.slice(0, 10), { day: "numeric", month: "short" })}`}. Signed notes can&apos;t be edited.</> : lastSaved ? `Last saved ${fmt(lastSaved.slice(0, 10), { day: "numeric", month: "short" })} ${lastSaved.slice(11, 16)}` : "Not saved yet"}
          </span>
          {!locked && (
            <div className="ka-button-row">
              <Button type="submit" loading={saving && !confirmSign} disabled={!dirty || saving}>{lastSaved && !dirty ? "Saved" : "Save draft"}</Button>
              <Button variant="primary" icon="lock" disabled={filled < 4 || saving} onClick={() => setConfirmSign(true)}>Sign & lock</Button>
            </div>
          )}
        </footer>
      </form>

      <div className="ka-note__next">
        <span>After the session</span>
        <Link href={`/activity-library`}><Icon name="spark" /> Assign a worksheet</Link>
        <Link href={`/assessments`}><Icon name="check" /> Send an assessment</Link>
        <Link href={`/calendar`}><Icon name="calendar" /> Book next session</Link>
      </div>

      <Dialog
        open={confirmSign}
        onClose={() => !saving && setConfirmSign(false)}
        title="Sign this note?"
        description="Signing locks the note and records it in the audit log. You won't be able to edit it afterwards."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmSign(false)} disabled={saving}>Keep editing</Button>
            <Button variant="primary" icon="lock" loading={saving} onClick={() => persist(true)}>{saving ? "Signing…" : "Sign & lock"}</Button>
          </>
        }
      />
    </Card>
  );
}
