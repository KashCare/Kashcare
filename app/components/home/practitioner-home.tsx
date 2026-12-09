'use client';

import Link from "next/link";
import { useState } from "react";
import { Icon, LeafMark } from "./icons";

export default function PractitionerHome() {
  const [assistantVisibility, setAssistantVisibility] = useState<"auto" | "open" | "closed">("auto");
  const [assistantExpanded, setAssistantExpanded] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  return (
    <main className="ease-home">
      <header className="ease-home__header">
        <Link className="ease-home__brand" href="/" aria-label="KashCare home">
          <span>Kash</span><strong>Care</strong>
        </Link>
        <div className="ease-home__header-actions">
          <Link className="ease-home__icon-button" href="/#faq" aria-label="Help">?</Link>
          <button
            type="button"
            className="ease-home__icon-button ease-home__icon-button--alerts"
            aria-label="Notifications"
            aria-expanded={notificationsOpen}
            onClick={() => setNotificationsOpen((open) => !open)}
          >
            <Icon name="bell" />
            <span aria-label="3 notifications">3</span>
          </button>
          <Link className="ease-home__profile" href="/dashboard" aria-label="Open practitioner dashboard">
            <span className="ease-home__avatar">AK</span>
            <span>
              <strong>Dr. Sharma</strong>
              <small>Demo practice</small>
            </span>
          </Link>
        </div>
        {notificationsOpen && (
          <div className="ease-home__notifications" role="dialog" aria-label="Notifications">
            <strong>Notifications</strong>
            <p>Demo reminder: review upcoming sessions.</p>
            <p>Workspace data shown here is illustrative.</p>
          </div>
        )}
      </header>

      <div className="ease-home__workspace">
        <section className="ease-home__content" aria-label="Practice home">
          <div className="ease-home__hero">
            <p>Demo workspace</p>
            <h1>Welcome back, <em>Dr. Sharma</em></h1>
            <span>A clear view of your practice, all in one place.</span>
            <a href="#practice-assistant" onClick={() => setAssistantVisibility("open")}>
              <span className="ease-home__assistant-mark"><LeafMark /></span>
              Open assistant
              <b>3</b>
            </a>
          </div>

          <article className="ease-home__trust">
            <div className="ease-home__trust-head">
              <strong>Public profile preview</strong>
              <span>Demo data</span>
            </div>
            <div className="ease-home__trust-rating">
              <b aria-hidden="true">★</b>
              <span>No ratings yet</span>
            </div>
          </article>

          <section className="ease-home__sessions" aria-labelledby="sessions-title">
            <div className="ease-home__section-heading">
              <h2 id="sessions-title">Today&apos;s sessions</h2>
              <Link href="/calendar">View schedule</Link>
            </div>
            <div className="ease-home__session-empty">
              <span className="ease-home__session-icon"><Icon name="calendar" /></span>
              <div>
                <strong>Client 02 · Follow-up</strong>
                <p>Today at 11:00 AM · sample session</p>
              </div>
              <Link href="/calendar">Open schedule</Link>
            </div>
          </section>

          <div className="ease-home__cards">
            <section className="ease-home__card" aria-labelledby="attention-title">
              <div className="ease-home__section-heading">
                <h2 id="attention-title">Needs your attention</h2>
              </div>
              <p>All caught up. Nothing needs you right now.</p>
              <Link href="/assessments">Review assessments</Link>
            </section>

            <section className="ease-home__card" aria-labelledby="followups-title">
              <div className="ease-home__section-heading">
                <h2 id="followups-title">Follow-ups</h2>
              </div>
              <div className="ease-home__followup">
                <span><Icon name="whatsapp" /></span>
                <div><strong>Client 01</strong><small>Sample follow-up reminder</small></div>
                <Link href="/calendar" aria-label="Open follow-ups in schedule">›</Link>
              </div>
            </section>

            <section className="ease-home__card ease-home__earnings" id="earnings" aria-labelledby="earnings-title">
              <div className="ease-home__section-heading">
                <h2 id="earnings-title">Earnings</h2>
              </div>
              <div className="ease-home__earning-total">
                <strong>₹38,600</strong>
                <span>This month</span>
              </div>
              <div className="ease-home__kiara-note">
                <span><Icon name="spark" /></span>
                <p><strong>Kiara says</strong><small>Your earnings are 12% higher than last month.</small></p>
              </div>
            </section>
          </div>
          <p className="ease-home__demo-note">All people, appointments and figures in this preview are sample data.</p>
        </section>

        <aside
          className={`ease-home__assistant${assistantVisibility === "open" ? " is-open" : ""}${assistantVisibility === "closed" ? " is-closed" : ""}${assistantExpanded ? " is-expanded" : ""}`}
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
              <button type="button" aria-label="Close assistant" onClick={() => setAssistantVisibility("closed")}>×</button>
            </div>
            <div className="ease-home__assistant-body">
              <div className="ease-home__assistant-message">
                <strong>Welcome to your workspace</strong>
                <p>Use the shortcuts below to explore the demo.</p>
                <span>Sample information only.</span>
              </div>
              <h3>You can also ask Kiara to...</h3>
              <div className="ease-home__shortcuts">
                <Link href="/calendar"><Icon name="calendar" /><span>View schedule</span></Link>
                <Link href="/assessments"><Icon name="notes" /><span>Explore assessments</span></Link>
                <Link href="/calendar"><Icon name="clock" /><span>Check my schedule</span></Link>
              </div>
              <div className="ease-home__assistant-links">
                <a href="#earnings"><Icon name="chart" />Practice insights</a>
                <button type="button" onClick={() => setNotificationsOpen(true)}><Icon name="bell" />Notifications <b>3 new</b></button>
                <Link href="/#faq"><span aria-hidden="true">?</span>Help</Link>
              </div>
            </div>
        </aside>
      </div>

      <nav className="ease-home__bottom-nav" aria-label="Application navigation">
        <Link href="/dashboard" className="is-active" aria-current="page"><Icon name="chart" /><span>Home</span></Link>
        <Link href="/calendar"><Icon name="calendar" /><span>Schedule</span></Link>
        <Link href="/assessments"><Icon name="notes" /><span>Assessments</span></Link>
        <Link href="/#faq"><span className="ease-home__more">?</span><span>Help</span></Link>
      </nav>
    </main>
  );
}
