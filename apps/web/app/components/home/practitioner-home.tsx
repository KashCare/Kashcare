'use client';

import Link from "next/link";
import { useState } from "react";
import { Icon, LeafMark } from "./icons";
import WorkspaceShell from "../workspace/workspace-shell";
import IndividualHome from "../dashboard/individual-home";
import ClinicHome from "../dashboard/clinic-home";
import InstitutionHome from "../dashboard/institution-home";
import { useScoredSubmissions } from "../assessments/shared";
import { selectReviewedRisks, selectRole, useDemoStore } from "../../lib/demo-store";

const ASSISTANT_SUGGESTIONS = 2;

export default function PractitionerHome() {
  const storedRole = useDemoStore(selectRole);
  const role = storedRole ?? "individual";
  const submissions = useScoredSubmissions();
  const reviewed = useDemoStore(selectReviewedRisks);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantExpanded, setAssistantExpanded] = useState(false);

  const openRisks = submissions.filter((item) => item.risk && !reviewed.includes(item.id));
  const notifications = [
    ...(openRisks.length ? [`${openRisks.length} client${openRisks.length > 1 ? "s" : ""} flagged for risk. Review today.`] : []),
    "A new assessment response is ready to review.",
    "3 assessments are still waiting for clients.",
  ];

  const openAssistant = () => setAssistantOpen(true);
  const closeAssistant = () => {
    setAssistantOpen(false);
    setAssistantExpanded(false);
  };

  return (
    <WorkspaceShell active="home" notifications={notifications}>
      <div className={`ease-home__workspace${assistantOpen ? " has-assistant" : ""}`}>
        <section className="ease-home__content" aria-label="Home">
          {storedRole === null && (
            <p className="ka-notice ka-notice--setup">
              <Icon name="spark" />
              <span>You&apos;re seeing the individual practitioner workspace. <Link href="/choose-role">Choose your account type</Link> to set up the right menu and permissions.</span>
            </p>
          )}
          {role === "individual" && <IndividualHome onOpenAssistant={openAssistant} assistantOpen={assistantOpen} />}
          {role === "clinic" && <ClinicHome />}
          {role === "institution" && <InstitutionHome />}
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
              <p>
                {openRisks.length > 0
                  ? `${openRisks.length} risk flag${openRisks.length > 1 ? "s" : ""} need a same-day check-in. `
                  : ""}
                3 assessments are still waiting to be completed.
              </p>
              <span>Sample information only.</span>
            </div>
            <h3>You can also ask Kiara to...</h3>
            <div className="ease-home__shortcuts">
              <Link href="/assessments"><Icon name="notes" /><span>Send an assessment</span></Link>
              <Link href="/assessments/results"><Icon name="chart" /><span>Review results</span></Link>
              <Link href="/reports"><Icon name="mail" /><span>Write a report</span></Link>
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
    </WorkspaceShell>
  );
}
