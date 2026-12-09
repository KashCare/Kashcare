"use client";

import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { Icon } from "../components/home/icons";
import WorkspaceShell, { roleProfiles } from "../components/workspace/workspace-shell";
import { BandChip, ScoreTrendChart, useScoredSubmissions } from "../components/assessments/shared";
import { DISCLAIMER, scales, type ScaleId } from "../lib/assessments";
import { formatDate, sampleClients } from "../lib/demo-data";
import { demoActions, selectAudit, selectPlan, selectRole, useDemoStore } from "../lib/demo-store";
import { useTodayIso } from "../lib/use-today";

const templates = {
  intake: {
    label: "Intake report",
    notes: "Client attended the intake session and described the presenting concern in their own words. Baseline screening was completed.",
    recommendations: "Weekly individual sessions for 8 weeks. Repeat screening every 2 weeks to monitor change.",
  },
  progress: {
    label: "Progress report",
    notes: "Client has attended sessions regularly and engaged well with between-session tasks.",
    recommendations: "Continue the current plan. Review goals at the next session and repeat screening in 2 weeks.",
  },
  discharge: {
    label: "Discharge summary",
    notes: "Treatment goals agreed at intake have been reviewed with the client.",
    recommendations: "Discharge from regular sessions with a relapse-prevention plan. Booster session offered in 3 months.",
  },
  referral: {
    label: "Referral letter",
    notes: "I am referring this client for further assessment. A summary of screening results is included below.",
    recommendations: "Please consider a medical review. I am happy to share further information with the client's consent.",
  },
} as const;

type TemplateId = keyof typeof templates;

export default function ReportBuilder() {
  const searchParams = useSearchParams();
  const plan = useDemoStore(selectPlan);
  const role = useDemoStore(selectRole) ?? "individual";
  const audit = useDemoStore(selectAudit);
  const submissions = useScoredSubmissions();

  const [clientId, setClientId] = useState(searchParams.get("client") ?? sampleClients[0].id);
  const [templateId, setTemplateId] = useState<TemplateId>("progress");
  const [notes, setNotes] = useState<string>(templates.progress.notes);
  const [recommendations, setRecommendations] = useState<string>(templates.progress.recommendations);
  const [signature, setSignature] = useState(roleProfiles[role].name);
  const [shareWith, setShareWith] = useState("Client");
  const [consentRecorded, setConsentRecorded] = useState(false);
  const [shared, setShared] = useState<string | null>(null);

  const client = sampleClients.find((item) => item.id === clientId) ?? sampleClients[0];
  const clientSubs = useMemo(() => submissions.filter((item) => item.clientId === client.id), [submissions, client.id]);
  const scaleIds = [...new Set(clientSubs.map((item) => item.scaleId))] as ScaleId[];
  const chartScale = scaleIds[0];
  const today = useTodayIso();

  const pickTemplate = (id: TemplateId) => {
    setTemplateId(id);
    setNotes(templates[id].notes);
    setRecommendations(templates[id].recommendations);
  };

  const exportPdf = () => {
    demoActions.recordAudit("Report exported", `${templates[templateId].label} for ${client.name}`);
    window.print();
  };

  const share = () => {
    demoActions.recordAudit("Report shared", `${templates[templateId].label} for ${client.name} with ${shareWith.toLowerCase()}`);
    setShared(shareWith);
  };

  if (plan !== "pro") {
    return (
      <WorkspaceShell active="reports">
        <div className="ka-page">
          <div className="ka-page__head"><div><p className="ka-eyebrow">Pro feature</p><h1>Reports</h1></div></div>
          <div className="ka-card ka-locked-chart ka-locked-chart--page">
            <Icon name="lock" />
            <strong>One-click professional reports are part of Pro</strong>
            <p>Create intake reports, progress reports, discharge summaries and referral letters with scores, bands and trend charts filled in for you.</p>
            <button type="button" className="ka-button ka-button--primary" onClick={() => demoActions.setPlan("pro")}>Switch demo to Pro</button>
          </div>
        </div>
      </WorkspaceShell>
    );
  }

  return (
    <WorkspaceShell active="reports">
      <div className="ka-page">
        <div className="ka-page__head ka-no-print">
          <div>
            <p className="ka-eyebrow">Report generation</p>
            <h1>Reports</h1>
          </div>
          <div className="ka-page__actions">
            <button type="button" className="ka-button ka-button--primary" onClick={exportPdf}>Export PDF</button>
          </div>
        </div>

        <div className="ka-report-layout">
          <aside className="ka-card ka-report-controls ka-no-print" aria-label="Report settings">
            <label className="ka-field">
              <span>Client</span>
              <select value={clientId} onChange={(event) => setClientId(event.target.value)}>
                {sampleClients.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <fieldset className="ka-field">
              <legend>Template</legend>
              <div className="ka-template-list">
                {(Object.keys(templates) as TemplateId[]).map((id) => (
                  <label key={id} className={templateId === id ? "is-active" : undefined}>
                    <input type="radio" name="template" checked={templateId === id} onChange={() => pickTemplate(id)} />
                    {templates[id].label}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="ka-field">
              <span>Practitioner notes</span>
              <textarea rows={5} value={notes} onChange={(event) => setNotes(event.target.value)} />
            </label>
            <label className="ka-field">
              <span>Recommendations</span>
              <textarea rows={4} value={recommendations} onChange={(event) => setRecommendations(event.target.value)} />
            </label>
            <label className="ka-field">
              <span>Signed by</span>
              <input value={signature} onChange={(event) => setSignature(event.target.value)} />
            </label>

            <div className="ka-share">
              <h2>Share securely</h2>
              <label className="ka-field">
                <span>Share with</span>
                <select value={shareWith} onChange={(event) => { setShareWith(event.target.value); setShared(null); }}>
                  <option>Client</option>
                  <option>Referring doctor</option>
                </select>
              </label>
              <label className="ka-check">
                <input type="checkbox" checked={consentRecorded} onChange={(event) => setConsentRecorded(event.target.checked)} />
                <span>The client has given consent to share this report{shareWith === "Client" ? "" : " with the referring doctor"}.</span>
              </label>
              <button type="button" className="ka-button" disabled={!consentRecorded} onClick={share}>Create secure link</button>
              {shared && <p className="ka-success" role="status"><Icon name="check" /> Secure link created for {shared.toLowerCase()} (demo). Logged in the audit trail.</p>}
            </div>
          </aside>

          <article className="ka-report-sheet" aria-label="Report preview">
            <header className="ka-report-sheet__head">
              <div className="ka-report-sheet__logo" aria-hidden="true">K</div>
              <div>
                <strong>{roleProfiles[role].practice}</strong>
                <span>Confidential clinical report</span>
              </div>
              <span className="ka-report-sheet__date">{today && formatDate(today)}</span>
            </header>

            <h2>{templates[templateId].label}</h2>
            <dl className="ka-report-sheet__client">
              <div><dt>Client</dt><dd>{client.name}</dd></div>
              <div><dt>Age</dt><dd>{client.age}</dd></div>
              <div><dt>In care since</dt><dd>{formatDate(client.startedOn)}</dd></div>
              <div><dt>Practitioner</dt><dd>{client.therapist}</dd></div>
            </dl>

            <h3>Assessments given</h3>
            {scaleIds.length === 0 ? (
              <p>No assessments completed yet.</p>
            ) : (
              <table className="ka-table">
                <thead><tr><th scope="col">Scale</th><th scope="col">First</th><th scope="col">Latest</th><th scope="col">Current band</th></tr></thead>
                <tbody>
                  {scaleIds.map((id) => {
                    const series = clientSubs.filter((item) => item.scaleId === id);
                    const latest = series[0];
                    const first = series[series.length - 1];
                    return (
                      <tr key={id}>
                        <td>{scales[id].shortName}</td>
                        <td>{first.score} <small>({formatDate(first.completedOn)})</small></td>
                        <td>{latest.score} <small>({formatDate(latest.completedOn)})</small></td>
                        <td><BandChip band={latest.band} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            {chartScale && (
              <>
                <h3>{scales[chartScale].shortName} trend</h3>
                <ScoreTrendChart
                  scaleId={chartScale}
                  points={clientSubs.filter((item) => item.scaleId === chartScale).slice().reverse().map((item) => ({ date: item.completedOn, score: item.score }))}
                />
              </>
            )}

            <h3>Practitioner notes</h3>
            <p className="ka-report-sheet__text">{notes}</p>
            <h3>Recommendations</h3>
            <p className="ka-report-sheet__text">{recommendations}</p>

            <div className="ka-report-sheet__sign">
              <div><span className="ka-report-sheet__line">{signature}</span><small>Signature</small></div>
              <div><span className="ka-report-sheet__line">{today && formatDate(today)}</span><small>Date</small></div>
            </div>
            <p className="ka-report-sheet__disclaimer">{DISCLAIMER}</p>
          </article>
        </div>

        <section className="ka-card ka-no-print" aria-labelledby="audit-title">
          <div className="ka-card__head"><h2 id="audit-title">Audit log</h2><span className="ka-muted ka-small">Who sent, exported or shared what</span></div>
          {audit.length === 0 ? (
            <p className="ka-empty">No activity yet. Exports and shares will appear here.</p>
          ) : (
            <ul className="ka-rows">
              {audit.slice(0, 8).map((entry) => (
                <li key={entry.id}>
                  <span className="ka-avatar"><Icon name="shield" /></span>
                  <div><strong>{entry.action}</strong><small>{entry.detail} · {new Date(entry.at).toLocaleString("en-IN")}</small></div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </WorkspaceShell>
  );
}
