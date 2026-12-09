"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/home/icons";
import WorkspaceNavigation from "../components/home/workspace-navigation";

type Assessment = {
  name: string;
  shortName: string;
  category: string;
  duration: string;
  items: number;
  description: string;
  tone: "blue" | "green" | "violet" | "orange";
};

const assessments: Assessment[] = [
  { name: "Generalized Anxiety Disorder", shortName: "GAD-7", category: "Anxiety", duration: "2 min", items: 7, description: "Screen and monitor symptoms of generalized anxiety.", tone: "blue" },
  { name: "Patient Health Questionnaire", shortName: "PHQ-9", category: "Depression", duration: "3 min", items: 9, description: "Measure depression severity and track change over time.", tone: "violet" },
  { name: "Rosenberg Self-Esteem Scale", shortName: "RSES", category: "Wellbeing", duration: "3 min", items: 10, description: "Assess global self-esteem and wellbeing.", tone: "green" },
  { name: "Perceived Stress Scale", shortName: "PSS-10", category: "Stress", duration: "3 min", items: 10, description: "Understand perceived stress across the recent period.", tone: "orange" },
  { name: "Outcome Rating Scale", shortName: "ORS", category: "Progress", duration: "2 min", items: 4, description: "Quickly review the client's experience of progress.", tone: "blue" },
  { name: "Session Rating Scale", shortName: "SRS", category: "Progress", duration: "2 min", items: 4, description: "Gather feedback on the therapeutic relationship.", tone: "green" },
];

export default function AssessmentsPage() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [selected, setSelected] = useState<Assessment | null>(null);
  const dialogRef = useRef<HTMLElement | null>(null);
  const dialogCloseRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!selected) return;

    const previousFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const closeDialog = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelected(null);
        return;
      }

      if (event.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href], input:not(:disabled), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    dialogCloseRef.current?.focus();
    document.addEventListener("keydown", closeDialog);
    return () => {
      document.removeEventListener("keydown", closeDialog);
      previousFocus?.focus();
    };
  }, [selected]);

  const categories = ["All", "Anxiety", "Depression", "Wellbeing", "Stress", "Progress"];
  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return assessments.filter((assessment) =>
      (category === "All" || assessment.category === category) &&
      (!normalized || `${assessment.name} ${assessment.shortName} ${assessment.category}`.toLowerCase().includes(normalized))
    );
  }, [category, query]);

  return (
    <main className="ease-assessments">
      <WorkspaceNavigation active="assessments" />

      <section className="ease-assessments__main">
        <header className="ease-assessments__header">
          <label>
            <Icon name="mail" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search assessments"
              aria-label="Search assessments"
            />
          </label>
          <div>
            <button type="button" className="ease-assessments__icon-button" aria-label="Notifications"><Icon name="bell" /></button>
            <span>DS</span>
          </div>
        </header>

        <div className="ease-assessments__content">
          <div className="ease-assessments__title">
            <div>
              <p>Clinical tools</p>
              <h1>Assessments</h1>
            </div>
            <button
              type="button"
              onClick={() => setSelected(filtered[0] ?? null)}
              disabled={filtered.length === 0}
            >
              Preview a sample
            </button>
          </div>

          <div className="ease-assessments__toolbar">
            <div className="ease-assessments__filters" aria-label="Assessment categories">
              {categories.map((item) => (
                <button
                  type="button"
                  className={category === item ? "is-active" : undefined}
                  aria-pressed={category === item}
                  onClick={() => setCategory(item)}
                  key={item}
                >
                  {item}
                </button>
              ))}
            </div>
            <div className="ease-assessments__layout" role="group" aria-label="View layout">
              <button type="button" className={layout === "grid" ? "is-active" : undefined} aria-label="Grid view" aria-pressed={layout === "grid"} onClick={() => setLayout("grid")}>▦</button>
              <button type="button" className={layout === "list" ? "is-active" : undefined} aria-label="List view" aria-pressed={layout === "list"} onClick={() => setLayout("list")}>☷</button>
            </div>
          </div>

          {filtered.length > 0 ? (
            <div className={`ease-assessments__cards is-${layout}`}>
              {filtered.map((assessment) => (
                <article className="ease-assessment-card" key={assessment.shortName}>
                  <div className={`ease-assessment-card__mark is-${assessment.tone}`} aria-hidden="true">
                    {assessment.shortName.slice(0, 2)}
                  </div>
                  <div className="ease-assessment-card__body">
                    <div>
                      <span>{assessment.category}</span>
                      <h2>{assessment.shortName}</h2>
                    </div>
                    <p>{assessment.name}</p>
                    <small>{assessment.description}</small>
                  </div>
                  <div className="ease-assessment-card__meta">
                    <span><Icon name="clock" />{assessment.duration}</span>
                    <span>{assessment.items} items</span>
                  </div>
                  <button type="button" onClick={() => setSelected(assessment)}>View assessment</button>
                </article>
              ))}
            </div>
          ) : (
            <div className="ease-assessments__empty">
              <Icon name="notes" />
              <h2>No assessments found</h2>
              <p>Try another name or category.</p>
            </div>
          )}
        </div>
      </section>

      {selected && (
        <div className="ease-assessment-dialog-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setSelected(null);
        }}>
          <section
            ref={dialogRef}
            className="ease-assessment-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="assessment-dialog-title"
          >
            <button
              ref={dialogCloseRef}
              type="button"
              className="ease-assessment-dialog__close"
              aria-label="Close assessment details"
              onClick={() => setSelected(null)}
            >
              ×
            </button>
            <span className={`ease-assessment-card__mark is-${selected.tone}`} aria-hidden="true">{selected.shortName.slice(0, 2)}</span>
            <p>{selected.category}</p>
            <h2 id="assessment-dialog-title">{selected.name} ({selected.shortName})</h2>
            <p>{selected.description}</p>
            <div className="ease-assessment-dialog__meta">
              <span>{selected.duration}</span>
              <span>{selected.items} items</span>
              <span>Clinical tool</span>
            </div>
            <p className="ease-assessment-dialog__notice">Illustrative product preview. Confirm validated scoring, interpretation and workflow requirements before clinical use.</p>
            <button type="button" onClick={() => setSelected(null)}>Close</button>
          </section>
        </div>
      )}

    </main>
  );
}
