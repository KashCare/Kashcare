"use client";

import { useState } from "react";

const sections = [
  { label: "Overview", icon: "⌂" },
  { label: "Clients", icon: "◉" },
  { label: "Appointments", icon: "▦" },
  { label: "Session notes", icon: "▤" },
  { label: "Treatment plans", icon: "♡" },
] as const;

type PreviewSection = (typeof sections)[number]["label"];
type PracticeType = "individual" | "clinic" | "school" | "college";

const previewContent: Record<
  PreviewSection,
  {
    eyebrow: string;
    title: string;
    description: string;
    listTitle: string;
    rows: { time: string; title: string; detail: string; tag: string }[];
  }
> = {
  Overview: {
    eyebrow: "PRACTICE OVERVIEW",
    title: "A clearer view of your day",
    description: "A sample snapshot of a practice workspace.",
    listTitle: "Upcoming appointments",
    rows: [
      { time: "09:30", title: "Client 01", detail: "Initial consultation", tag: "Confirmed" },
      { time: "11:00", title: "Client 02", detail: "Follow-up session", tag: "Confirmed" },
      { time: "14:30", title: "Client 03", detail: "Review session", tag: "Upcoming" },
    ],
  },
  Clients: {
    eyebrow: "CLIENT WORKSPACE",
    title: "Client information, organised",
    description: "Sample profiles with no real client information.",
    listTitle: "Recent client records",
    rows: [
      { time: "01", title: "Client 01", detail: "Profile · Updated recently", tag: "Active" },
      { time: "02", title: "Client 02", detail: "Intake · In progress", tag: "Review" },
      { time: "03", title: "Client 03", detail: "Profile · Ready to review", tag: "Active" },
    ],
  },
  Appointments: {
    eyebrow: "SCHEDULE",
    title: "A considered view of the day",
    description: "Illustrative appointments for demonstration only.",
    listTitle: "Today’s schedule",
    rows: [
      { time: "09:30", title: "Client 01", detail: "Initial consultation · 50 min", tag: "Confirmed" },
      { time: "11:00", title: "Client 02", detail: "Follow-up session · 45 min", tag: "Confirmed" },
      { time: "14:30", title: "Client 03", detail: "Review session · 50 min", tag: "Upcoming" },
    ],
  },
  "Session notes": {
    eyebrow: "DOCUMENTATION",
    title: "A place for session notes",
    description: "Sample workflow labels, not clinical records.",
    listTitle: "Recent documentation",
    rows: [
      { time: "Today", title: "Client 01", detail: "Session note · Draft", tag: "Draft" },
      { time: "Mon", title: "Client 02", detail: "Session note · In progress", tag: "Review" },
      { time: "Fri", title: "Client 03", detail: "Session note · Saved", tag: "Saved" },
    ],
  },
  "Treatment plans": {
    eyebrow: "CARE WORKFLOWS",
    title: "Keep plans in view",
    description: "Illustrative plan labels for the product preview.",
    listTitle: "Plan activity",
    rows: [
      { time: "01", title: "Client 01", detail: "Plan review · Next session", tag: "Planned" },
      { time: "02", title: "Client 02", detail: "Goals · Ready to review", tag: "Review" },
      { time: "03", title: "Client 03", detail: "Progress · Check-in due", tag: "Planned" },
    ],
  },
};

const practiceContent: Record<
  PracticeType,
  {
    label: string;
    profile: string;
    workspace: string;
    overviewTitle: string;
    description: string;
    metrics: [string, string, string];
  }
> = {
  individual: {
    label: "Individual practice",
    profile: "Practitioner",
    workspace: "Individual demo",
    overviewTitle: "A clearer view of your day",
    description: "An illustrative workflow for an independent practice.",
    metrics: ["Appointments", "Client profiles", "Practice tasks"],
  },
  clinic: {
    label: "Clinic workspace",
    profile: "Clinic team",
    workspace: "Clinic demo",
    overviewTitle: "A shared view of the practice",
    description: "An illustrative workflow for a shared clinic workspace.",
    metrics: ["Appointments", "Client profiles", "Team tasks"],
  },
  school: {
    label: "School workspace",
    profile: "Support team",
    workspace: "School demo",
    overviewTitle: "A clearer view of student support",
    description: "An illustrative workflow for a school wellbeing team.",
    metrics: ["Appointments", "Student profiles", "Support tasks"],
  },
  college: {
    label: "College workspace",
    profile: "Campus team",
    workspace: "College demo",
    overviewTitle: "A shared view of campus wellbeing",
    description: "An illustrative workflow for a college support service.",
    metrics: ["Appointments", "Student profiles", "Follow-up tasks"],
  },
};

export default function ProductPreview() {
  const [activeSection, setActiveSection] = useState<PreviewSection>("Overview");
  const [practiceType, setPracticeType] = useState<PracticeType>("individual");
  const activeContent = previewContent[activeSection];
  const activePractice = practiceContent[practiceType];

  return (
    <div className="product-demo">
      <div className="preview-modebar">
        <div className="preview-mode-copy">
          <strong>Explore a sample workflow</strong>
          <span>Choose a practice type</span>
        </div>
        <div className="preview-mode-switch" role="group" aria-label="Demo practice type">
          <button
            aria-pressed={practiceType === "individual"}
            className={practiceType === "individual" ? "preview-mode-button active" : "preview-mode-button"}
            onClick={() => setPracticeType("individual")}
            type="button"
          >
            Individual practice
          </button>
          <button
            aria-pressed={practiceType === "clinic"}
            className={practiceType === "clinic" ? "preview-mode-button active" : "preview-mode-button"}
            onClick={() => setPracticeType("clinic")}
            type="button"
          >
            Clinic
          </button>
          <button
            aria-pressed={practiceType === "school"}
            className={practiceType === "school" ? "preview-mode-button active" : "preview-mode-button"}
            onClick={() => setPracticeType("school")}
            type="button"
          >
            School
          </button>
          <button
            aria-pressed={practiceType === "college"}
            className={practiceType === "college" ? "preview-mode-button active" : "preview-mode-button"}
            onClick={() => setPracticeType("college")}
            type="button"
          >
            College
          </button>
        </div>
      </div>

      <div className="product-preview">
        <div className="preview-chrome" aria-hidden="true">
          <div className="chrome-dots"><i /><i /><i /></div>
          <span className="chrome-address">workspace.kashcare</span>
          <span className="chrome-lock">DEMO</span>
        </div>

        <div className="preview-app">
          <aside className="preview-sidebar">
            <div className="preview-brand">
              <span className="preview-brand-mark">K</span>
              <span>KashCare</span>
            </div>
            <p className="preview-nav-label">PRACTICE</p>
            <nav className="preview-nav" aria-label="Interactive product preview">
              {sections.map((section) => (
                <button
                  aria-pressed={activeSection === section.label}
                  className={activeSection === section.label ? "preview-nav-item active" : "preview-nav-item"}
                  key={section.label}
                  onClick={() => setActiveSection(section.label)}
                  type="button"
                >
                  <span aria-hidden="true">{section.icon}</span>
                  {section.label}
                </button>
              ))}
            </nav>
            <div className="preview-profile">
              <span className="preview-avatar">DR</span>
              <span><strong>{activePractice.profile}</strong><small>{activePractice.workspace}</small></span>
            </div>
          </aside>

          <div className="preview-main">
            <div className="preview-topbar">
              <div className="preview-breadcrumb">{activePractice.label} <span>/</span> {activeSection}</div>
              <span className="preview-top-avatar" aria-hidden="true">DR</span>
            </div>
            <section aria-live="polite" className="preview-panel">
              <p className="preview-eyebrow">{activeContent.eyebrow}</p>
              <div className="preview-heading">
                <div>
                  <h2>{activeSection === "Overview" ? activePractice.overviewTitle : activeContent.title}</h2>
                  <p>{activeSection === "Overview" ? activePractice.description : activeContent.description}</p>
                </div>
                <span className="preview-date">DEMO</span>
              </div>

              <div className="preview-metrics">
                <div className="preview-metric">
                  <span>{activePractice.metrics[0]}</span>
                  <strong>04</strong>
                  <small>sample entries</small>
                </div>
                <div className="preview-metric">
                  <span>{activePractice.metrics[1]}</span>
                  <strong>12</strong>
                  <small>demo records</small>
                </div>
                <div className="preview-metric preview-metric-highlight">
                  <span>{activePractice.metrics[2]}</span>
                  <strong>03</strong>
                  <small>sample items</small>
                </div>
              </div>

              <div className="preview-list-header">
                <h3>{activeContent.listTitle}</h3>
                <span>Sample data</span>
              </div>
              <div className="preview-rows">
                {activeContent.rows.map((row) => (
                  <div className="preview-row" key={`${activeSection}-${row.time}-${row.title}`}>
                    <span className="preview-row-time">{row.time}</span>
                    <span className="preview-row-copy">
                      <strong>{row.title}</strong>
                      <small>{row.detail}</small>
                    </span>
                    <span className="preview-row-tag">{row.tag}</span>
                  </div>
                ))}
              </div>

              <p className="preview-disclaimer">
                Illustrative demo data only. No real client records are shown.
              </p>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
