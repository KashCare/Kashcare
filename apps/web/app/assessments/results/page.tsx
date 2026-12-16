"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Icon } from "../../components/home/icons";
import WorkspaceShell from "../../components/workspace/workspace-shell";
import { BandChip, ChangeIndicator, Disclaimer, useScoredSubmissions } from "../../components/assessments/shared";
import { scales } from "../../lib/assessments";
import { clientById, formatDate } from "../../lib/demo-data";
import { demoActions, selectReviewedRisks, useDemoStore } from "../../lib/demo-store";

export default function ResultsPage() {
  const submissions = useScoredSubmissions();
  const reviewed = useDemoStore(selectReviewedRisks);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const protocolDialog = useRef<HTMLDialogElement>(null);

  // Default to the newest result, so finishing a live assessment lands on its score.
  const selected = submissions.find((item) => item.id === selectedId) ?? submissions[0];
  if (!selected) return null;

  const scale = scales[selected.scaleId];
  const client = clientById(selected.clientId);
  const riskOpen = selected.risk && !reviewed.includes(selected.id);

  return (
    <WorkspaceShell active="assessments">
      <div className="ka-page">
        <div className="ka-page__head">
          <div>
            <p className="ka-eyebrow"><Link href="/assessments">Assessments</Link> / Results</p>
            <h1>Scored results</h1>
          </div>
        </div>

        <div className="ka-results">
          <section className="ka-card ka-results__list" aria-labelledby="recent-title">
            <div className="ka-card__head"><h2 id="recent-title">Recent results</h2></div>
            <ul className="ka-rows ka-rows--select">
              {submissions.slice(0, 14).map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-pressed={item.id === selected.id}
                    className={item.id === selected.id ? "is-active" : undefined}
                    onClick={() => setSelectedId(item.id)}
                  >
                    <span className="ka-avatar">{clientById(item.clientId)?.initials}</span>
                    <span className="ka-rows__text">
                      <strong>{clientById(item.clientId)?.name} · {scales[item.scaleId].shortName}</strong>
                      <small>{formatDate(item.completedOn)}{item.source === "live" ? " · live" : item.source === "link" ? " · via link" : ""}</small>
                    </span>
                    {item.risk && <span className="ka-risk-dot" title="Risk flag"><span className="sr-only">Risk flag</span></span>}
                    <BandChip band={item.band} score={item.score} />
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className="ka-results__detail" aria-labelledby="result-title">
            {selected.risk && (
              <div className={`ka-risk-banner${riskOpen ? "" : " is-reviewed"}`} role={riskOpen ? "alert" : undefined}>
                <Icon name="alert" />
                <div>
                  <strong>{riskOpen ? "Risk flag: thoughts of self-harm reported" : "Risk flag reviewed"}</strong>
                  <p>
                    {client?.name} answered “{scale.options.find((o) => o.value === selected.answers[8])?.label.en}” to PHQ-9 item 9.
                    This has been added to Follow-ups as <b>Urgent</b>. The client does not see this alert.
                  </p>
                  <div className="ka-risk-banner__actions">
                    <button type="button" className="ka-button ka-button--danger" onClick={() => protocolDialog.current?.showModal()}>
                      Open safety protocol
                    </button>
                    {riskOpen && (
                      <button type="button" className="ka-button" onClick={() => demoActions.markRiskReviewed(selected.id)}>
                        Mark as reviewed
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            <article className="ka-card ka-score">
              <div className="ka-score__head">
                <div>
                  <p className="ka-muted">{client?.name} · {formatDate(selected.completedOn)}</p>
                  <h2 id="result-title">{scale.name} ({scale.shortName})</h2>
                </div>
                <Link className="ka-button" href={`/clients?client=${selected.clientId}`}>View progress</Link>
              </div>
              <div className="ka-score__main">
                <div className="ka-score__number">
                  <strong>{selected.score}</strong>
                  <span>out of {scale.maxScore}</span>
                </div>
                <div className="ka-score__band">
                  <BandChip band={selected.band} />
                  <ChangeIndicator current={selected.score} previous={selected.previous?.score} scaleId={selected.scaleId} />
                  {scale.interpretationNote && <p className="ka-muted ka-small">{scale.interpretationNote}</p>}
                </div>
              </div>
              <div className="ka-bandbar" aria-hidden="true">
                {scale.bands.map((band) => (
                  <span
                    key={band.label}
                    className={`ka-bandbar__seg ka-band--${band.tone}${band === selected.band ? " is-current" : ""}`}
                    style={{ flex: band.max - band.min + 1 }}
                  >
                    {band.label}
                  </span>
                ))}
              </div>

              <h3 className="ka-subtitle">Responses</h3>
              <ol className="ka-responses">
                {scale.items.map((item, index) => {
                  const value = selected.answers[index];
                  const reversed = scale.reverseItems?.includes(index + 1);
                  const isRiskItem = selected.scaleId === "phq9" && index === 8 && value > 0;
                  return (
                    <li key={item} className={isRiskItem ? "is-risk" : undefined}>
                      <span>{item}{reversed && <em> (reverse-scored)</em>}</span>
                      <b>{scale.options.find((option) => option.value === value)?.label.en} · {reversed ? 3 - value : value}</b>
                    </li>
                  );
                })}
              </ol>
              <div className="ka-score__foot">
                <Link className="ka-button ka-button--primary" href={`/reports?client=${selected.clientId}`}>Create report</Link>
                <Link className="ka-button" href="/assessments">Send again</Link>
              </div>
              <Disclaimer />
            </article>
          </section>
        </div>
      </div>

      <dialog ref={protocolDialog} className="ka-dialog" aria-labelledby="protocol-title">
        <form method="dialog" className="ka-dialog__close"><button aria-label="Close">×</button></form>
        <div className="ka-dialog__body" id="safety-protocol">
          <h2 id="protocol-title">Practice safety protocol</h2>
          <p className="ka-muted ka-small">Sample protocol. Replace it with your practice&apos;s own, reviewed by a clinician.</p>
          <ol className="ka-list">
            <li>Contact the client the same day to check on their safety.</li>
            <li>Complete a structured risk assessment and record it in the session notes.</li>
            <li>Agree a safety plan with the client, including who they can contact.</li>
            <li>If there is immediate danger, contact emergency services (112) and the client&apos;s emergency contact.</li>
            <li>Share crisis support: Tele-MANAS 14416 (free, 24×7).</li>
            <li>Consult your supervisor and document every action taken.</li>
          </ol>
        </div>
      </dialog>
    </WorkspaceShell>
  );
}
