'use client';

import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon, LeafMark } from "./icons";
import WorkspaceNavigation from "./workspace-navigation";

type FollowUpStatus = "open" | "checked-in" | "called" | "dismissed";

type FollowUpClient = {
  id: string;
  initials: string;
  name: string;
  lastSession: string;
  daysSince: number;
  insight: string;
};

// Sample data only — replace with the practitioner's real data once the data layer exists.
const todaysSessions: { id: string; client: string; type: string; time: string }[] = [];

const followUpClients: FollowUpClient[] = [
  { id: "f1", initials: "AM", name: "Aarav M.", lastSession: "3 months ago", daysSince: 89, insight: "Attended 6 sessions in a row, then stopped after a rescheduled appointment." },
  { id: "f2", initials: "NK", name: "Neha K.", lastSession: "3 months ago", daysSince: 89, insight: "Completed a mood worksheet before the last session; no follow-up was booked." },
  { id: "f3", initials: "IP", name: "Ishaan P.", lastSession: "3 months ago", daysSince: 89, insight: "Asked about a session package during the last visit." },
  { id: "f4", initials: "SR", name: "Sara R.", lastSession: "2 months ago", daysSince: 71, insight: "Last assessment showed improvement; a review session could confirm progress." },
  { id: "f5", initials: "KD", name: "Kabir D.", lastSession: "2 months ago", daysSince: 66, insight: "Cancelled the last booking with no reason given." },
  { id: "f6", initials: "MJ", name: "Meera J.", lastSession: "2 months ago", daysSince: 60, insight: "Usually books every 3 weeks; this gap is longer than usual." },
  { id: "f7", initials: "RV", name: "Rohan V.", lastSession: "7 weeks ago", daysSince: 52, insight: "Mentioned exams coming up; may want to restart afterwards." },
  { id: "f8", initials: "TA", name: "Tara A.", lastSession: "7 weeks ago", daysSince: 50, insight: "Has an unused session left in their package." },
  { id: "f9", initials: "DG", name: "Dev G.", lastSession: "6 weeks ago", daysSince: 45, insight: "Opened the last check-in message but didn't reply." },
  { id: "f10", initials: "PS", name: "Priya S.", lastSession: "6 weeks ago", daysSince: 44, insight: "Requested evening slots, which are now available." },
  { id: "f11", initials: "YB", name: "Yash B.", lastSession: "6 weeks ago", daysSince: 43, insight: "First consultation only; no second session booked." },
];

const VISIBLE_FOLLOW_UPS = 3;
const ASSISTANT_SUGGESTIONS = 2;

export default function PractitionerHome() {
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantExpanded, setAssistantExpanded] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [today, setToday] = useState("");
  const [showAllFollowUps, setShowAllFollowUps] = useState(false);
  const [expandedInsight, setExpandedInsight] = useState<string | null>(null);
  const [followUpStatus, setFollowUpStatus] = useState<Record<string, FollowUpStatus>>({});

  // Date is formatted on the client so it matches the practitioner's own day.
  useEffect(() => {
    const updateDate = () => {
      const now = new Date();
      const weekday = now.toLocaleDateString("en-IN", { weekday: "long" });
      const dayMonth = now.toLocaleDateString("en-IN", { day: "numeric", month: "long" });
      setToday(`${weekday} · ${dayMonth}`);
    };
    updateDate();
  }, []);

  const openAssistant = () => setAssistantOpen(true);
  const closeAssistant = () => {
    setAssistantOpen(false);
    setAssistantExpanded(false);
  };

  const pendingFollowUps = followUpClients.filter((client) => followUpStatus[client.id] !== "dismissed");
  const visibleFollowUps = showAllFollowUps ? pendingFollowUps : pendingFollowUps.slice(0, VISIBLE_FOLLOW_UPS);
  const hiddenCount = pendingFollowUps.length - visibleFollowUps.length;
  const setStatus = (id: string, status: FollowUpStatus) =>
    setFollowUpStatus((current) => ({ ...current, [id]: status }));

  const assistantButton = (className: string) => (
    <button
      type="button"
      className={className}
      aria-controls="practice-assistant"
      aria-expanded={assistantOpen}
      onClick={assistantOpen ? closeAssistant : openAssistant}
    >
      <span className="ease-dash__assistant-mark"><LeafMark /></span>
      {assistantOpen ? "Close assistant" : "Open assistant"}
      <b aria-label={`${ASSISTANT_SUGGESTIONS} suggestions`}>{ASSISTANT_SUGGESTIONS}</b>
    </button>
  );

  return (
    <main className="ease-home">
      <WorkspaceNavigation active="home" />
      <header className="ease-home__header">
        <Link className="ease-home__brand" href="/" aria-label="KashCare home">
          <span>Kash</span><strong>Care</strong>
        </Link>
        <div className="ease-home__header-actions">
          <Link className="ease-dash__help" href="/#faq">
            Need help <span aria-hidden="true">?</span>
          </Link>
          <button
            type="button"
            className="ease-home__icon-button ease-home__icon-button--alerts"
            aria-label="Notifications, 3 new"
            aria-expanded={notificationsOpen}
            onClick={() => setNotificationsOpen((open) => !open)}
          >
            <Icon name="bell" />
            <span aria-hidden="true">3</span>
          </button>
          <Link className="ease-home__profile" href="/onboarding" aria-label="Practice profile">
            <span className="ease-home__avatar">RS</span>
            <span>
              <strong>Dr. R. Sharma</strong>
              <small>Demo practice | Psychological wellness &amp; therapy</small>
            </span>
          </Link>
        </div>
        {notificationsOpen && (
          <div className="ease-home__notifications" role="dialog" aria-label="Notifications">
            <strong>Notifications</strong>
            <p>3 clients haven&apos;t had a session in over 80 days.</p>
            <p>A new assessment response is ready to review.</p>
            <p>Workspace data shown here is illustrative.</p>
          </div>
        )}
      </header>

      <div className={`ease-home__workspace${assistantOpen ? " has-assistant" : ""}`}>
        <section className="ease-home__content" aria-label="Practice home">
          <div className="ease-dash">
            {/* Row 1: greeting + trust score */}
            <div className="ease-dash__hero">
              <p className="ease-dash__date">{today || " "}</p>
              <h1>Hi Dr. Sharma</h1>
              <p className="ease-dash__status">
                {todaysSessions.length === 0
                  ? "No more sessions today."
                  : `${todaysSessions.length} sessions left today.`}
              </p>
              {assistantButton("ease-dash__assistant-button")}
            </div>

            <section className="ease-dash__card ease-dash__trust" aria-labelledby="trust-title">
              <div className="ease-dash__trust-body">
                <div>
                  <h2 id="trust-title">TrustScore</h2>
                  <p><b aria-hidden="true">★</b> No ratings yet</p>
                </div>
                <strong className="ease-dash__trust-score" aria-label="Trust score 9.6 out of 10">9.6</strong>
              </div>
              <div className="ease-dash__trust-links">
                <Link href="/dashboard#trust-title"><Icon name="check" /> Reviews <span aria-hidden="true">›</span></Link>
                <Link href="/onboarding"><Icon name="clients" /> Edit your public profile <span aria-hidden="true">›</span></Link>
              </div>
            </section>

            {/* Row 2: sessions + attention */}
            <section className="ease-dash__card ease-dash__sessions" aria-labelledby="sessions-title">
              <div className="ease-dash__card-head">
                <h2 id="sessions-title">Today&apos;s sessions</h2>
                <Link href="/calendar">View schedule</Link>
              </div>
              {todaysSessions.length === 0 ? (
                <div className="ease-dash__empty">
                  <span className="ease-dash__empty-icon"><Icon name="calendar" /></span>
                  <strong>No sessions today</strong>
                  <p>Enjoy your free day!</p>
                </div>
              ) : (
                <ul className="ease-dash__session-list">
                  {todaysSessions.map((session) => (
                    <li key={session.id}>
                      <span className="ease-dash__session-time">{session.time}</span>
                      <div><strong>{session.client}</strong><small>{session.type}</small></div>
                      <Link href="/calendar">Open</Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="ease-dash__card ease-dash__attention" aria-labelledby="attention-title">
              <div className="ease-dash__card-head">
                <h2 id="attention-title">Needs your attention</h2>
              </div>
              <div className="ease-dash__empty">
                <span className="ease-dash__empty-icon is-green"><Icon name="check" /></span>
                <strong>All caught up</strong>
                <p>Nothing needs you right now.</p>
                {assistantButton("ease-dash__ghost-button")}
              </div>
            </section>

            {/* Row 3: follow-ups + earnings */}
            <section className="ease-dash__card ease-dash__followups" id="follow-ups" aria-labelledby="followups-title">
              <div className="ease-dash__card-head">
                <h2 id="followups-title">Follow-ups</h2>
              </div>
              <p className="ease-dash__followup-summary">
                <Icon name="whatsapp" />
                <span>Automatic follow-ups brought in <strong>₹0</strong> in the last 30 days</span>
              </p>
              <div className="ease-dash__followup-intro">
                <strong>{pendingFollowUps.length} clients might appreciate hearing from you</strong>
                <p>A short, personal note can help someone feel remembered.</p>
              </div>

              {pendingFollowUps.length === 0 ? (
                <div className="ease-dash__empty">
                  <strong>You&apos;re up to date</strong>
                  <p>No clients need a check-in right now.</p>
                </div>
              ) : (
                <ul className="ease-dash__followup-list">
                  {visibleFollowUps.map((client) => {
                    const status = followUpStatus[client.id] ?? "open";
                    const insightOpen = expandedInsight === client.id;
                    return (
                      <li key={client.id} className="ease-dash__followup">
                        <div className="ease-dash__followup-top">
                          <span className="ease-dash__initials" aria-hidden="true">{client.initials}</span>
                          <div className="ease-dash__followup-who">
                            <strong>{client.name}</strong>
                            <small>Last session {client.lastSession}</small>
                          </div>
                          <div className="ease-dash__followup-flag">
                            <span>Reach out soon</span>
                            <small>No session in {client.daysSince} days</small>
                          </div>
                        </div>

                        <button
                          type="button"
                          className="ease-dash__insight-toggle"
                          aria-expanded={insightOpen}
                          onClick={() => setExpandedInsight(insightOpen ? null : client.id)}
                        >
                          <Icon name="spark" /> What else Kiara noticed
                          <span aria-hidden="true">{insightOpen ? "−" : "+"}</span>
                        </button>
                        {insightOpen && <p className="ease-dash__insight">{client.insight}</p>}

                        {status === "open" ? (
                          <div className="ease-dash__followup-actions">
                            <button type="button" className="is-primary" onClick={() => setStatus(client.id, "checked-in")}>
                              <Icon name="whatsapp" /> Send a check-in
                            </button>
                            <button type="button" onClick={() => setStatus(client.id, "called")}>Call</button>
                            <button type="button" className="is-quiet" onClick={() => setStatus(client.id, "dismissed")}>Not now</button>
                          </div>
                        ) : (
                          <p className="ease-dash__followup-done" role="status">
                            <Icon name="check" />
                            {status === "checked-in" ? "Check-in sent (demo)" : "Call logged (demo)"}
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}

              {pendingFollowUps.length > VISIBLE_FOLLOW_UPS && (
                <button
                  type="button"
                  className="ease-dash__show-more"
                  onClick={() => setShowAllFollowUps((value) => !value)}
                >
                  {showAllFollowUps ? "Show less" : `Show ${hiddenCount} more`}
                </button>
              )}
            </section>

            <section className="ease-dash__card ease-dash__earnings" id="earnings" aria-labelledby="earnings-title">
              <div className="ease-dash__card-head">
                <h2 id="earnings-title">Earnings</h2>
              </div>
              <div className="ease-dash__kiara">
                <span className="ease-dash__kiara-avatar"><LeafMark /></span>
                <div>
                  <strong>Kiara says</strong>
                  <p>&ldquo;A few open slots are going unbooked. Filling them could add ₹3,500 to this month.&rdquo;</p>
                  <button type="button" onClick={openAssistant}>Know more</button>
                </div>
              </div>
            </section>
          </div>
          <p className="ease-home__demo-note">All people, appointments and figures in this preview are sample data.</p>
        </section>

        <aside
          className={`ease-home__assistant${assistantOpen ? " is-open" : ""}${assistantExpanded ? " is-expanded" : ""}`}
          id="practice-assistant"
          aria-label="Practice assistant"
        >
          <div className="ease-home__assistant-head">
            <span className="ease-home__assistant-avatar"><LeafMark /></span>
            <div>
              <h2>Kiara <span aria-hidden="true">✦</span></h2>
              <p>Your practice assistant</p>
            </div>
            <button
              type="button"
              aria-label={assistantExpanded ? "Return assistant to panel" : "Expand assistant"}
              aria-pressed={assistantExpanded}
              onClick={() => setAssistantExpanded((expanded) => !expanded)}
            >
              ↗
            </button>
            <button type="button" aria-label="Close assistant" onClick={closeAssistant}>×</button>
          </div>
          <div className="ease-home__assistant-body">
            <div className="ease-home__assistant-message">
              <strong>{ASSISTANT_SUGGESTIONS} suggestions for today</strong>
              <p>{followUpClients.length} clients haven&apos;t had a session in over 6 weeks, and a few slots this week are still open.</p>
              <span>Sample information only.</span>
            </div>
            <h3>You can also ask Kiara to...</h3>
            <div className="ease-home__shortcuts">
              <Link href="/calendar"><Icon name="calendar" /><span>View schedule</span></Link>
              <Link href="/assessments"><Icon name="notes" /><span>Explore assessments</span></Link>
              <Link href="/activity-library"><Icon name="spark" /><span>Explore activities</span></Link>
            </div>
            <div className="ease-home__assistant-links">
              <a href="#follow-ups" onClick={() => setAssistantExpanded(false)}><Icon name="whatsapp" />Follow-ups</a>
              <a href="#earnings" onClick={() => setAssistantExpanded(false)}><Icon name="chart" />Practice insights</a>
              <button type="button" onClick={() => setNotificationsOpen(true)}><Icon name="bell" />Notifications <b>3 new</b></button>
            </div>
          </div>
        </aside>
      </div>

      {!assistantOpen && (
        <button type="button" className="ease-dash__fab" aria-label="Open Kiara, your practice assistant" onClick={openAssistant}>
          <LeafMark />
          <b aria-hidden="true">{ASSISTANT_SUGGESTIONS}</b>
        </button>
      )}
    </main>
  );
}
