'use client';

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { Icon, LeafMark } from "../home/icons";
import { BandChip, useScoredSubmissions } from "../assessments/shared";
import { higherIsBetter, scales } from "../../lib/assessments";
import { DEMO_TODAY, clientById, formatDate, formatTime, rupees, samplePending } from "../../lib/demo-data";
import { StatCard } from "../ui";
import { addDays, useInvoices, useNotes, useSessions, weekStartOf } from "../../lib/practice";
import { selectReviewedRisks, selectSent, useDemoStore } from "../../lib/demo-store";
import { useTodayIso } from "../../lib/use-today";


type FollowUp = { id: string; initials: string; name: string; reason: string; days: number };

const overdueFollowUps: FollowUp[] = [
  { id: "f1", initials: "TA", name: "Tara A.", reason: "Missed last session", days: 12 },
  { id: "f2", initials: "RV", name: "Rohan V.", reason: "Repeat GAD-7 overdue", days: 9 },
  { id: "f3", initials: "PS", name: "Priya S.", reason: "No session in 6 weeks", days: 44 },
];

const noSubscribe = () => () => {};
const formatToday = () => {
  const now = new Date();
  return `${now.toLocaleDateString("en-IN", { weekday: "long" })} · ${now.toLocaleDateString("en-IN", { day: "numeric", month: "long" })}`;
};

export default function IndividualHome({ onOpenAssistant, assistantOpen }: { onOpenAssistant: () => void; assistantOpen: boolean }) {
  const submissions = useScoredSubmissions();
  const reviewed = useDemoStore(selectReviewedRisks);
  const sent = useDemoStore(selectSent);
  // Formatted in the browser so it matches the practitioner's own day; empty during server render.
  const today = useSyncExternalStore(noSubscribe, formatToday, () => "");
  const [doneFollowUps, setDoneFollowUps] = useState<string[]>([]);

  const riskFlags = submissions.filter((item) => item.risk && !reviewed.includes(item.id));
  const pending = [...sent, ...samplePending];
  const sessions = useSessions();
  const notes = useNotes();
  const invoices = useInvoices();
  // Today's sessions come from the same schedule the calendar uses.
  const todaysSessions = sessions
    .filter((session) => session.date === DEMO_TODAY && session.status !== "cancelled")
    .map((session) => ({
      id: session.id,
      client: clientById(session.clientId)?.name ?? "Client",
      type: `${session.type} · ${session.mode === "Online" ? "Video" : "In person"}`,
      time: formatTime(session.start),
      due: session.type === "Follow-up" ? "PHQ-9 due today" : null,
    }));
  const weekStart = weekStartOf(DEMO_TODAY);
  const weekSessions = sessions.filter((session) => session.date >= weekStart && session.date <= addDays(weekStart, 6) && session.status !== "cancelled");
  const notesToFinish = sessions.filter((session) => session.status === "completed" && !notes[session.id]?.signed).length;
  const outstanding = invoices.filter((invoice) => invoice.status !== "paid");

  // Score improvements: each client's latest attempt this month compared with their previous attempt.
  const month = useTodayIso().slice(0, 7);
  const improvements = useMemo(() => {
    const seen = new Set<string>();
    return submissions
      .filter((item) => item.completedOn.slice(0, 7) === month && item.previous)
      .filter((item) => {
        const key = `${item.clientId}-${item.scaleId}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((item) => {
        const diff = item.score - (item.previous?.score ?? item.score);
        const better = higherIsBetter(item.scaleId) ? diff > 0 : diff < 0;
        return { item, diff, better };
      });
  }, [submissions, month]);
  const improvedCount = improvements.filter((entry) => entry.better).length;

  return (
    <div className="ease-dash ka-home">
      <div className="ease-dash__hero">
        <p className="ease-dash__date">{today || " "}</p>
        <h1>Hi Dr. Sharma</h1>
        <p className="ease-dash__status">
          {todaysSessions.length} sessions today · {pending.length} assessments waiting
          {riskFlags.length ? ` · ${riskFlags.length} risk flag${riskFlags.length > 1 ? "s" : ""}` : ""}
        </p>
        <button
          type="button"
          className="ease-dash__assistant-button"
          aria-controls="practice-assistant"
          aria-expanded={assistantOpen}
          onClick={onOpenAssistant}
        >
          <span className="ease-dash__assistant-mark"><LeafMark /></span>
          Open assistant <b aria-label="2 suggestions">2</b>
        </button>
      </div>

      {/* Feedback rating */}
      <section className="ease-dash__card" aria-labelledby="trust-title">
        <div className="ease-dash__trust-body">
          <div>
            <h2 id="trust-title">Feedback rating</h2>
            <p><b aria-hidden="true">★</b> 4.8 average from 23 client ratings</p>
          </div>
          <strong className="ease-dash__trust-score" aria-label="TrustScore 9.6 out of 10">9.6</strong>
        </div>
        <div className="ease-dash__trust-links">
          <Link href="/dashboard#trust-title"><Icon name="check" /> Read reviews <span aria-hidden="true">›</span></Link>
          <Link href="/onboarding"><Icon name="clients" /> Edit your public profile <span aria-hidden="true">›</span></Link>
        </div>
      </section>

      {/* Key practice statistics */}
      <div className="ka-stats ka-home__wide" aria-label="Practice at a glance">
        <StatCard label="Sessions this week" value={weekSessions.length} icon="calendar" hint={`${todaysSessions.length} today`} href="/calendar" />
        <StatCard label="Notes to finish" value={notesToFinish} icon="notes" delta={notesToFinish ? "Action needed" : "All signed"} deltaTone={notesToFinish ? "negative" : "positive"} href="/sessions" />
        <StatCard label="Outstanding" value={rupees(outstanding.reduce((sum, invoice) => sum + invoice.amount, 0))} icon="rupee" hint={`${outstanding.length} invoices`} href="/finances" />
        <StatCard label="Assessments waiting" value={pending.length} icon="check" hint="Sent, not yet completed" href="/assessments" />
      </div>

      {/* Clients flagged for risk */}
      <section className={`ease-dash__card ka-risk-card${riskFlags.length ? " is-active" : ""}`} aria-labelledby="risk-title">
        <div className="ease-dash__card-head">
          <h2 id="risk-title">Clients flagged for risk</h2>
          {riskFlags.length > 0 && <span className="ka-tag ka-tag--danger">{riskFlags.length} urgent</span>}
        </div>
        {riskFlags.length === 0 ? (
          <div className="ease-dash__empty">
            <span className="ease-dash__empty-icon is-green"><Icon name="check" /></span>
            <strong>No open risk flags</strong>
            <p>PHQ-9 item 9 answers above 0 will appear here straight away.</p>
          </div>
        ) : (
          <ul className="ka-rows">
            {riskFlags.map((item) => (
              <li key={item.id}>
                <span className="ka-avatar ka-avatar--danger">{clientById(item.clientId)?.initials}</span>
                <div>
                  <strong>{clientById(item.clientId)?.name}</strong>
                  <small>PHQ-9 item 9 (self-harm thoughts) answered above 0 · {formatDate(item.completedOn)}</small>
                </div>
                <Link className="ka-button ka-button--danger" href="/assessments/results">Review now</Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Today's sessions */}
      <section className="ease-dash__card" aria-labelledby="sessions-title">
        <div className="ease-dash__card-head">
          <h2 id="sessions-title">Today&apos;s sessions</h2>
          <Link href="/calendar">View schedule</Link>
        </div>
        {todaysSessions.length === 0 && (
          <div className="ease-dash__empty">
            <span className="ease-dash__empty-icon is-green"><Icon name="calendar" /></span>
            <strong>No sessions today</strong>
            <p>Open bookable hours show on your schedule.</p>
          </div>
        )}
        <ul className="ease-dash__session-list">
          {todaysSessions.map((session) => (
            <li key={session.id}>
              <span className="ease-dash__session-time">{session.time}</span>
              <div>
                <strong>{session.client}</strong>
                <small>{session.type}{session.due ? ` · ${session.due}` : ""}</small>
              </div>
              {session.due ? <Link href="/assessments/live/phq9">Start PHQ-9</Link> : <Link href={`/sessions?session=${session.id}`}>Open</Link>}
            </li>
          ))}
        </ul>
      </section>

      {/* Pending assessments */}
      <section className="ease-dash__card" aria-labelledby="pending-title">
        <div className="ease-dash__card-head">
          <h2 id="pending-title">Pending assessments</h2>
          <Link href="/assessments">Send new</Link>
        </div>
        {pending.length === 0 ? (
          <div className="ease-dash__empty"><strong>Nothing pending</strong><p>Send your first PHQ-9 in 2 clicks.</p></div>
        ) : (
          <ul className="ka-rows">
            {pending.slice(0, 4).map((item) => (
              <li key={item.id}>
                <span className="ka-avatar">{clientById(item.clientId)?.initials}</span>
                <div>
                  <strong>{clientById(item.clientId)?.name} · {scales[item.scaleId].shortName}</strong>
                  <small>Sent {formatDate(item.sentOn)} by {item.method}</small>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Score improvements */}
      <section className="ease-dash__card" aria-labelledby="improve-title">
        <div className="ease-dash__card-head">
          <h2 id="improve-title">Score improvements this month</h2>
          <Link href="/clients">All clients</Link>
        </div>
        <p className="ka-home__stat"><strong>{improvedCount}</strong> of {improvements.length} re-assessed clients improved</p>
        <ul className="ka-rows">
          {improvements.slice(0, 4).map(({ item, diff, better }) => (
            <li key={item.id}>
              <span className="ka-avatar">{clientById(item.clientId)?.initials}</span>
              <div>
                <strong>{clientById(item.clientId)?.name} · {scales[item.scaleId].shortName}</strong>
                <small className={better ? "ka-text-good" : diff === 0 ? undefined : "ka-text-bad"}>
                  {item.previous?.score} → {item.score} {diff === 0 ? "(no change)" : better ? "(improved)" : "(worse)"}
                </small>
              </div>
              <BandChip band={item.band} />
            </li>
          ))}
        </ul>
      </section>

      {/* Overdue follow-ups */}
      <section className="ease-dash__card" id="follow-ups" aria-labelledby="followups-title">
        <div className="ease-dash__card-head">
          <h2 id="followups-title">Overdue follow-ups</h2>
        </div>
        <ul className="ka-rows">
          {riskFlags.map((item) => (
            <li key={`urgent-${item.id}`}>
              <span className="ka-avatar ka-avatar--danger">{clientById(item.clientId)?.initials}</span>
              <div>
                <strong>{clientById(item.clientId)?.name} <span className="ka-tag ka-tag--danger">Urgent</span></strong>
                <small>Risk flag on PHQ-9 · contact today</small>
              </div>
              <Link className="ka-button ka-button--danger" href="/assessments/results">Open</Link>
            </li>
          ))}
          {overdueFollowUps.filter((item) => !doneFollowUps.includes(item.id)).map((item) => (
            <li key={item.id}>
              <span className="ka-avatar">{item.initials}</span>
              <div>
                <strong>{item.name}</strong>
                <small>{item.reason} · {item.days} days</small>
              </div>
              <button type="button" className="ka-button" onClick={() => setDoneFollowUps((list) => [...list, item.id])}>
                <Icon name="whatsapp" /> Check in
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* Revenue snapshot */}
      <section className="ease-dash__card" id="revenue" aria-labelledby="revenue-title">
        <div className="ease-dash__card-head">
          <h2 id="revenue-title">Revenue snapshot</h2>
          <span className="ka-muted ka-small">December</span>
        </div>
        <div className="ka-kpis">
          <div><strong>₹38,600</strong><span>Collected</span></div>
          <div><strong>₹7,200</strong><span>3 unpaid invoices</span></div>
          <div><strong>5</strong><span>Active packages (4 & 8 sessions)</span></div>
        </div>
        <div className="ease-dash__kiara">
          <span className="ease-dash__kiara-avatar"><LeafMark /></span>
          <div>
            <strong>Kiara says</strong>
            <p>&ldquo;Two unpaid invoices are over 14 days old. A gentle payment reminder usually helps.&rdquo;</p>
            <button type="button" onClick={onOpenAssistant}>Send reminders</button>
          </div>
        </div>
      </section>

      {/* Practice insights */}
      <section className="ease-dash__card ka-home__wide" id="insights" aria-labelledby="insights-title">
        <div className="ease-dash__card-head">
          <h2 id="insights-title">Practice insights</h2>
          <span className="ka-muted ka-small">Last 90 days</span>
        </div>
        <div className="ka-kpis ka-kpis--4">
          <div><strong>18</strong><span>Active clients</span></div>
          <div><strong>142</strong><span>Sessions held</span></div>
          <div><strong>−5.2</strong><span>Average PHQ-9 change (lower is better)</span></div>
          <div><strong>82%</strong><span>Retention after 4 sessions</span></div>
        </div>
      </section>
    </div>
  );
}
