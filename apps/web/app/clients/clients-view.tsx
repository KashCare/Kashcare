"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { Icon } from "../components/home/icons";
import WorkspaceShell from "../components/workspace/workspace-shell";
import { BandChip, Disclaimer, ScoreTrendChart, useScoredSubmissions } from "../components/assessments/shared";
import { higherIsBetter, scales, type ScaleId } from "../lib/assessments";
import { DEMO_TODAY, formatDate, formatTime, rupees, sampleClients, type Goal } from "../lib/demo-data";
import { demoActions, selectPlan, selectRole, useDemoStore } from "../lib/demo-store";
import { Avatar, Badge, Button, EmptyState, PageHeader, Progress, TabPanel, Tabs, toast } from "../components/ui";
import { fmt, sessionStatusLabel, sessionStatusTone, useAssignments, useGoals, useInvoices, useNotes, useSessions } from "../lib/practice";

type ProfileTab = "overview" | "sessions" | "plan" | "assessments" | "worksheets" | "payments";

export default function ClientsView() {
  const searchParams = useSearchParams();
  const role = useDemoStore(selectRole) ?? "individual";
  const plan = useDemoStore(selectPlan);
  const submissions = useScoredSubmissions();
  const initialClient = searchParams.get("client") ?? sampleClients[0].id;
  const [clientId, setClientId] = useState(initialClient);
  const [tab, setTab] = useState<ProfileTab>("overview");
  const sessions = useSessions();
  const notes = useNotes();
  const invoices = useInvoices();
  const assignments = useAssignments();
  const [scaleChoice, setScaleChoice] = useState<ScaleId | null>(null);

  const client = sampleClients.find((item) => item.id === clientId) ?? sampleClients[0];
  const clientSubmissions = useMemo(
    () => submissions.filter((item) => item.clientId === client.id),
    [submissions, client.id],
  );
  const scalesUsed = [...new Set(clientSubmissions.map((item) => item.scaleId))];
  const scaleId = scaleChoice && scalesUsed.includes(scaleChoice) ? scaleChoice : scalesUsed[0];
  const series = clientSubmissions.filter((item) => item.scaleId === scaleId).slice().reverse();
  const first = series[0];
  const latest = series[series.length - 1];
  const people = role === "institution" ? "Students" : "Clients";
  const clientSessions = sessions.filter((item) => item.clientId === client.id);
  const nextSession = clientSessions.find((item) => item.status === "scheduled" && item.date >= DEMO_TODAY);
  const clientInvoices = invoices.filter((item) => item.clientId === client.id);
  const clientAssignments = assignments.filter((item) => item.clientId === client.id);
  const balance = clientInvoices.filter((item) => item.status !== "paid").reduce((sum, item) => sum + item.amount, 0);
  const isAdmin = role === "clinic";

  return (
    <WorkspaceShell active="clients">
      <div className="ka-container">
        <PageHeader
          eyebrow={role === "clinic" ? "All therapists" : "Your caseload"}
          title={people}
          description={`${sampleClients.length} active · ${sessions.filter((item) => item.status === "scheduled" && item.date >= DEMO_TODAY).length} upcoming sessions`}
          actions={<Button variant="primary" icon="plus" onClick={() => toast("Client intake form link copied (demo)")}>Add {role === "institution" ? "student" : "client"}</Button>}
        />
        {role === "clinic" && (
          <p className="ka-notice"><Icon name="lock" /> Admin view: you see score summaries only. Session notes stay private to each therapist.</p>
        )}
        {role === "institution" && (
          <p className="ka-notice"><Icon name="lock" /> Individual results are visible only to the assigned counsellor.</p>
        )}

        <div className="ka-clients">
          <nav className="ka-card ka-clients__list" aria-label={people}>
            <ul className="ka-rows ka-rows--select">
              {sampleClients.map((item) => {
                const latestForClient = submissions.find((s) => s.clientId === item.id);
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-pressed={item.id === client.id}
                      className={item.id === client.id ? "is-active" : undefined}
                      onClick={() => { setClientId(item.id); setScaleChoice(null); }}
                    >
                      <span className="ka-avatar">{item.initials}</span>
                      <span className="ka-rows__text">
                        <strong>{item.name}</strong>
                        <small>{role === "clinic" ? item.therapist : item.concern}</small>
                      </span>
                      {latestForClient?.risk && <span className="ka-risk-dot" title="Risk flag"><span className="sr-only">Risk flag</span></span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          <section className="ka-card ka-profile" aria-labelledby="profile-title">
            <div className="ka-profile__head">
              <Avatar initials={client.initials} size="lg" />
              <div>
                <h2 id="profile-title">{client.name}</h2>
                <p className="ka-muted">Age {client.age} · {client.therapist} · in care since {formatDate(client.startedOn)}</p>
              </div>
              <div className="ka-button-row">
                <Button href={`/calendar`} icon="calendar">Book</Button>
                <Button variant="primary" href={`/reports?client=${client.id}`}>Create report</Button>
              </div>
            </div>

            <div className="ka-profile__tabs">
              <Tabs
                idPrefix="profile"
                label="Client profile"
                value={tab}
                onChange={setTab}
                items={[
                  { id: "overview", label: "Overview" },
                  { id: "sessions", label: "Sessions & notes", count: clientSessions.length },
                  { id: "plan", label: "Treatment plan" },
                  { id: "assessments", label: "Assessments", count: clientSubmissions.length },
                  { id: "worksheets", label: "Worksheets", count: clientAssignments.length },
                  { id: "payments", label: "Payments" },
                ]}
              />
            </div>

            <TabPanel idPrefix="profile" active={tab}>
            {tab === "overview" ? (
              <div className="ka-profile__body">
                <dl className="ka-facts">
                  <div><dt>Presenting concern</dt><dd>{client.concern}</dd></div>
                  <div><dt>Next session</dt><dd>{nextSession ? `${fmt(nextSession.date, { weekday: "short", day: "numeric", month: "short" })} · ${formatTime(nextSession.start)}` : "Not booked"}</dd></div>
                  <div><dt>Sessions attended</dt><dd>{clientSessions.filter((item) => item.status === "completed").length}</dd></div>
                  <div><dt>Last assessment</dt><dd>{clientSubmissions[0] ? `${scales[clientSubmissions[0].scaleId].shortName} · ${formatDate(clientSubmissions[0].completedOn)}` : "None yet"}</dd></div>
                  <div><dt>Open worksheets</dt><dd>{clientAssignments.filter((item) => item.status === "assigned").length}</dd></div>
                  <div><dt>Balance due</dt><dd>{balance ? rupees(balance) : "Nothing due"}</dd></div>
                </dl>
                {clientSubmissions[0]?.risk && (
                  <p className="ka-inline-error"><Icon name="alert" /> The latest PHQ-9 has a risk flag. Review it before the next session.</p>
                )}
              </div>
            ) : tab === "sessions" ? (
              <div className="ka-profile__body">
                {clientSessions.length === 0 ? (
                  <EmptyState icon="calendar" title="No sessions yet" action={<Button href="/calendar" size="sm">Book a session</Button>} />
                ) : (
                  <ul className="ka-list ka-boxed">
                    {clientSessions.slice().reverse().map((item) => {
                      const note = notes[item.id];
                      return (
                        <li key={item.id} className="ka-list-row">
                          <span className="ka-date-chip" aria-hidden="true">
                            <strong>{fmt(item.date, { day: "numeric" })}</strong>
                            <span>{fmt(item.date, { month: "short" })}</span>
                          </span>
                          <span>
                            <span className="ka-row-title">{item.type} · {formatTime(item.start)}</span>
                            <span className="ka-row-sub">
                              {fmt(item.date, { weekday: "long", day: "numeric", month: "long" })} · {item.mode}
                              {note && !isAdmin && <> · {note.signed ? "Note signed" : "Draft note"}</>}
                            </span>
                          </span>
                          <span className="ka-button-row">
                            <Badge tone={sessionStatusTone[item.status]}>{sessionStatusLabel[item.status]}</Badge>
                            {!isAdmin && (item.status === "completed" || note) && (
                              <Button size="sm" variant="ghost" href={`/sessions?session=${item.id}`}>{note ? "Open note" : "Write note"}</Button>
                            )}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ) : tab === "plan" ? (
              <TreatmentPlan clientId={client.id} readOnly={isAdmin} />
            ) : tab === "worksheets" ? (
              <div className="ka-profile__body">
                {clientAssignments.length === 0 ? (
                  <EmptyState icon="spark" title="No worksheets assigned" description="Assign an activity after a session to keep progress going." action={<Button href="/activity-library" size="sm">Browse activities</Button>} />
                ) : (
                  <ul className="ka-list ka-boxed">
                    {clientAssignments.map((item) => (
                      <li key={item.id} className="ka-list-row">
                        <span className="ka-stat__icon" aria-hidden="true"><Icon name="spark" /></span>
                        <span>
                          <span className="ka-row-title">{item.title}</span>
                          <span className="ka-row-sub">Assigned {formatDate(item.assignedOn)} · due {formatDate(item.dueOn)}</span>
                        </span>
                        <Badge tone={item.status === "completed" ? "success" : item.dueOn < DEMO_TODAY ? "warning" : "neutral"} dot>
                          {item.status === "completed" ? "Completed" : item.dueOn < DEMO_TODAY ? "Overdue" : "Assigned"}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
                <Button href="/activity-library" icon="plus" size="sm">Assign worksheet</Button>
              </div>
            ) : tab === "payments" ? (
              <div className="ka-profile__body">
                {clientInvoices.length === 0 ? (
                  <EmptyState icon="rupee" title="No invoices yet" />
                ) : (
                  <ul className="ka-list ka-boxed">
                    {clientInvoices.map((item) => (
                      <li key={item.id} className="ka-list-row">
                        <span className="ka-stat__icon" aria-hidden="true"><Icon name="rupee" /></span>
                        <span>
                          <span className="ka-row-title">{item.item} <span className="ka-num">· {rupees(item.amount)}</span></span>
                          <span className="ka-row-sub">{item.number} · due {formatDate(item.dueOn)}{item.method ? ` · ${item.method}` : ""}</span>
                        </span>
                        <Badge tone={item.status === "paid" ? "success" : item.status === "overdue" ? "danger" : "warning"} dot>
                          {item.status === "paid" ? "Paid" : item.status === "overdue" ? "Overdue" : "Due"}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
                <Button href="/finances" size="sm">Open payments</Button>
              </div>
            ) : scalesUsed.length === 0 ? (
              <p className="ka-empty">No assessments yet. <Link href="/assessments">Send a PHQ-9 in 2 clicks</Link>.</p>
            ) : (
              <div className="ka-profile__body">
                <div className="ka-segmented ka-segmented--inline" role="group" aria-label="Scale">
                  {scalesUsed.map((id) => (
                    <button type="button" key={id} aria-pressed={id === scaleId} className={id === scaleId ? "is-active" : undefined} onClick={() => setScaleChoice(id)}>
                      {scales[id].shortName}
                    </button>
                  ))}
                </div>

                {first && latest && (
                  <div className="ka-compare">
                    <div>
                      <span className="ka-muted ka-small">Start of treatment · {formatDate(first.completedOn)}</span>
                      <BandChip band={first.band} score={first.score} max={scales[scaleId].maxScore} />
                    </div>
                    <span className="ka-compare__arrow" aria-hidden="true">→</span>
                    <div>
                      <span className="ka-muted ka-small">Latest · {formatDate(latest.completedOn)}</span>
                      <BandChip band={latest.band} score={latest.score} max={scales[scaleId].maxScore} />
                    </div>
                    <p className="ka-compare__summary">
                      {series.length < 2
                        ? "One attempt so far."
                        : (() => {
                            const diff = latest.score - first.score;
                            const better = higherIsBetter(scaleId) ? diff > 0 : diff < 0;
                            return diff === 0
                              ? "No change since the start of treatment."
                              : `${Math.abs(diff)} points ${better ? "better" : "worse"} than at the start (${series.length} attempts).`;
                          })()}
                    </p>
                  </div>
                )}

                {plan === "pro" ? (
                  <ScoreTrendChart scaleId={scaleId} points={series.map((item) => ({ date: item.completedOn, score: item.score }))} />
                ) : (
                  <div className="ka-locked-chart">
                    <Icon name="lock" />
                    <strong>Trend charts are part of Pro</strong>
                    <p>See every score over time with the severity bands shaded behind it.</p>
                    <button type="button" className="ka-button ka-button--primary" onClick={() => demoActions.setPlan("pro")}>Switch demo to Pro</button>
                  </div>
                )}

                <table className="ka-table">
                  <caption className="sr-only">{scales[scaleId].shortName} attempts</caption>
                  <thead><tr><th scope="col">Date</th><th scope="col">Score</th><th scope="col">Band</th></tr></thead>
                  <tbody>
                    {series.slice().reverse().map((item) => (
                      <tr key={item.id} className={item.risk ? "is-risk" : undefined}>
                        <td>{formatDate(item.completedOn)}</td>
                        <td>{item.score}{item.risk && <span className="ka-tag ka-tag--danger">Risk flag</span>}</td>
                        <td><BandChip band={item.band} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <Disclaimer />
              </div>
            )}
            </TabPanel>
          </section>
        </div>
      </div>
    </WorkspaceShell>
  );
}

const goalTone: Record<Goal["status"], { tone: "success" | "warning" | "primary"; label: string }> = {
  "on-track": { tone: "primary", label: "On track" },
  "needs-attention": { tone: "warning", label: "Needs attention" },
  achieved: { tone: "success", label: "Achieved" },
};

function TreatmentPlan({ clientId, readOnly }: { clientId: string; readOnly: boolean }) {
  const goals = useGoals(clientId);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [measure, setMeasure] = useState("");

  const update = (next: Goal[]) => demoActions.saveGoals(clientId, next);

  return (
    <div className="ka-profile__body">
      {goals.length === 0 ? (
        <EmptyState icon="target" title="No goals yet" description="Agree two or three goals with the client and track them here." />
      ) : (
        <ul className="ka-goals">
          {goals.map((goal) => (
            <li key={goal.id}>
              <div className="ka-goals__top">
                <span>
                  <span className="ka-row-title">{goal.title}</span>
                  <span className="ka-row-sub">Measured by: {goal.measure}</span>
                </span>
                <Badge tone={goalTone[goal.status].tone} dot>{goalTone[goal.status].label}</Badge>
              </div>
              {readOnly && (
                <div className="ka-goals__bar">
                <Progress value={goal.progress} label={`${goal.title} progress`} tone={goal.status === "needs-attention" ? "warning" : goal.status === "achieved" ? "success" : "primary"} />
                <span className="ka-num">{goal.progress}%</span>
              </div>
              )}
              {!readOnly && (
                <label className="ka-goals__edit">
                  <span className="sr-only">Update progress for {goal.title}</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={goal.progress}
                    aria-valuetext={`${goal.progress}%`}
                    onChange={(event) => {
                      const progress = Number(event.target.value);
                      update(goals.map((item) => (item.id === goal.id ? { ...item, progress, status: progress >= 100 ? "achieved" : item.status === "achieved" ? "on-track" : item.status } : item)));
                    }}
                  />
                  <select
                    aria-label={`Status for ${goal.title}`}
                    value={goal.status}
                    onChange={(event) => update(goals.map((item) => (item.id === goal.id ? { ...item, status: event.target.value as Goal["status"] } : item)))}
                  >
                    <option value="on-track">On track</option>
                    <option value="needs-attention">Needs attention</option>
                    <option value="achieved">Achieved</option>
                  </select>
                  <span className="ka-num ka-goals__pct" aria-hidden="true">{goal.progress}%</span>
                </label>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (adding ? (
        <form
          className="ka-goal-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!title.trim()) return;
            update([...goals, { id: `g-${goals.length + 1}-${title.length}`, title: title.trim(), measure: measure.trim() || "Reviewed in session", progress: 0, status: "on-track" }]);
            setTitle("");
            setMeasure("");
            setAdding(false);
            toast("Goal added to the treatment plan");
          }}
        >
          <label className="ka-field"><span>Goal</span><input value={title} onChange={(event) => setTitle(event.target.value)} required autoFocus placeholder="e.g. Sleep 7 hours on most nights" /></label>
          <label className="ka-field"><span>How we&apos;ll measure it</span><input value={measure} onChange={(event) => setMeasure(event.target.value)} placeholder="e.g. Sleep diary, 5 nights a week" /></label>
          <div className="ka-button-row">
            <Button type="submit" variant="primary" size="sm">Add goal</Button>
            <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <Button size="sm" icon="plus" onClick={() => setAdding(true)}>Add goal</Button>
      ))}
    </div>
  );
}
