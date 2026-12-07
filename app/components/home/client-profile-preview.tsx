"use client";

import { Icon } from "./icons";

export default function ClientProfilePreview() {
  return (
    <div className="kc-client-preview" role="img" aria-label="Illustrative KashCare client profile with sample data">
      <aside>
        <span className="kc-client-preview__avatar">RK</span>
        <p><strong>Riya Kapoor</strong><small>Active client · 28 years</small></p>
        <div className="kc-client-preview__tabs">
          <button type="button" className="is-active">Overview</button>
          <button type="button">Sessions</button>
          <button type="button">Assessments</button>
          <button type="button">Progress</button>
        </div>
      </aside>

      <main>
        <div className="kc-client-preview__head">
          <div><small>Client profile</small><strong>Care overview</strong></div>
          <span>Illustrative</span>
        </div>

        <div className="kc-client-preview__summary">
          <article><small>Sessions</small><strong>6</strong><span>Completed</span></article>
          <article><small>Assessments</small><strong>3</strong><span>PHQ-9 · GAD-7</span></article>
          <article><small>Next session</small><strong>Thu</strong><span>17:00 · 50 min</span></article>
        </div>

        <div className="kc-client-preview__grid">
          <section>
            <div className="kc-client-preview__section"><h3>Progress timeline</h3><Icon name="chart" /></div>
            <div className="kc-client-preview__chart">
              <svg viewBox="0 0 360 150" fill="none" aria-hidden="true">
                <path d="M10 115C55 100 66 72 110 80C150 88 160 50 205 62C250 74 274 35 350 28" stroke="#059669" strokeWidth="5" strokeLinecap="round" />
                <circle cx="350" cy="28" r="7" fill="#059669" />
              </svg>
              <div><span>Jul</span><span>Aug</span><span>Sep</span><span>Oct</span></div>
            </div>
          </section>

          <section>
            <div className="kc-client-preview__section"><h3>Recent activity</h3><span>View all</span></div>
            <ul>
              <li><Icon name="notes" /><p><strong>Session note saved</strong><small>12 Dec · 4:30 PM</small></p></li>
              <li><Icon name="spark" /><p><strong>GAD-7 assessment</strong><small>9 Dec · Score updated</small></p></li>
              <li><Icon name="bell" /><p><strong>Follow-up scheduled</strong><small>5 Dec · Due in 7 days</small></p></li>
            </ul>
          </section>
        </div>
      </main>
    </div>
  );
}
