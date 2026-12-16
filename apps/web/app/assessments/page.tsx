"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { Icon } from "../components/home/icons";
import WorkspaceShell from "../components/workspace/workspace-shell";
import { Disclaimer } from "../components/assessments/shared";
import { freeScaleIds, proScales, scales, type ScaleId } from "../lib/assessments";
import { clientById, formatDate, samplePending, sampleClients } from "../lib/demo-data";
import { demoActions, selectPlan, selectRole, selectSent, useDemoStore } from "../lib/demo-store";

type Method = "Link" | "Email" | "WhatsApp";

export default function AssessmentsPage() {
  const plan = useDemoStore(selectPlan);
  const role = useDemoStore(selectRole) ?? "individual";
  const sent = useDemoStore(selectSent);
  const sendDialog = useRef<HTMLDialogElement>(null);
  const upgradeDialog = useRef<HTMLDialogElement>(null);

  const [scaleId, setScaleId] = useState<ScaleId>("phq9");
  const [clientId, setClientId] = useState(sampleClients[0].id);
  const [method, setMethod] = useState<Method>("WhatsApp");
  const [repeat, setRepeat] = useState("One time");
  const [guardianConsent, setGuardianConsent] = useState(false);
  const [sentLink, setSentLink] = useState<string | null>(null);

  const pending = useMemo(
    () => [...sent, ...samplePending.map((item) => ({ ...item, repeat: "One time" }))],
    [sent],
  );
  const needsGuardianConsent = role === "institution";
  const clientWord = role === "institution" ? "student" : "client";

  const openSend = (id: ScaleId) => {
    setScaleId(id);
    setSentLink(null);
    setGuardianConsent(false);
    sendDialog.current?.showModal();
  };

  const send = () => {
    const link = `${window.location.origin}/form/${scaleId}?client=${clientId}`;
    demoActions.sendAssessment({ clientId, scaleId, method, repeat, sentOn: new Date().toISOString() });
    setSentLink(link);
  };

  const shareHref = (link: string) => {
    const scale = scales[scaleId];
    const message = `Hi, please complete this short ${scale.shortName} check-in before our next session: ${link}`;
    if (method === "WhatsApp") return `https://wa.me/?text=${encodeURIComponent(message)}`;
    if (method === "Email") return `mailto:?subject=${encodeURIComponent("Your check-in")}&body=${encodeURIComponent(message)}`;
    return null;
  };

  return (
    <WorkspaceShell active="assessments">
      <div className="ka-page">
        <div className="ka-page__head">
          <div>
            <p className="ka-eyebrow">Built-in · validated · auto-scored</p>
            <h1>Assessments</h1>
            <p>Send a validated scale, get it scored instantly, and track change over time.</p>
          </div>
          <div className="ka-page__actions">
            <Link className="ka-button" href="/assessments/results">View results</Link>
            <button type="button" className="ka-button ka-button--primary" onClick={() => openSend("phq9")}>Send an assessment</button>
          </div>
        </div>

        <section aria-labelledby="free-title">
          <h2 id="free-title" className="ka-section-title">Included in your plan <span className="ka-tag ka-tag--free">Free</span></h2>
          <div className="ka-scale-grid">
            {freeScaleIds.map((id) => {
              const scale = scales[id];
              return (
                <article className="ka-scale-card" key={id}>
                  <div className="ka-scale-card__top">
                    <strong>{scale.shortName}</strong>
                    <span className="ka-tag">{scale.measures}</span>
                  </div>
                  <h3>{scale.name}</h3>
                  <p className="ka-muted">{scale.items.length} items · about {scale.minutes} min · score 0–{scale.maxScore}</p>
                  <p className="ka-licence"><Icon name="check" /> {scale.licence}</p>
                  <div className="ka-scale-card__actions">
                    <button type="button" className="ka-button ka-button--primary" onClick={() => openSend(id)}>Send</button>
                    <Link className="ka-button" href={`/assessments/live/${id}`}>Complete live</Link>
                    <Link className="ka-button ka-button--quiet" href={`/form/${id}`} target="_blank">Preview</Link>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <section aria-labelledby="pro-title">
          <h2 id="pro-title" className="ka-section-title">
            Pro library <span className="ka-tag ka-tag--pro">Pro</span>
          </h2>
          <p className="ka-muted">
            {plan === "pro"
              ? "You're on Pro. These scales are added as their licences are confirmed."
              : "Upgrade to Pro to unlock these scales, PDF reports and trend charts."}
          </p>
          <div className="ka-scale-grid ka-scale-grid--compact">
            {proScales.map((scale) => (
              <article className={`ka-scale-card${plan === "pro" ? "" : " is-locked"}`} key={scale.shortName}>
                <div className="ka-scale-card__top">
                  <strong>{scale.shortName}</strong>
                  {plan !== "pro" && <span className="ka-lock"><Icon name="lock" /><span className="sr-only">Locked</span></span>}
                </div>
                <h3>{scale.name}</h3>
                <p className="ka-muted">{scale.measures} · {scale.items} items{scale.audience ? ` · ${scale.audience}` : ""}</p>
                <p className={`ka-licence${scale.licence === "permission" ? " is-warning" : ""}`}>
                  <Icon name={scale.licence === "permission" ? "alert" : "check"} />
                  {scale.licence === "permission" ? "Licence required. " : ""}{scale.licenceNote}
                </p>
                {plan === "pro" ? (
                  <span className="ka-muted ka-small">Being added</span>
                ) : (
                  <button type="button" className="ka-button" onClick={() => upgradeDialog.current?.showModal()}>Upgrade to Pro</button>
                )}
              </article>
            ))}
          </div>
        </section>

        <section className="ka-card" aria-labelledby="pending-title">
          <div className="ka-card__head">
            <h2 id="pending-title">Sent &amp; waiting</h2>
            <span className="ka-muted ka-small">{pending.length} waiting for the {clientWord}</span>
          </div>
          {pending.length === 0 ? (
            <p className="ka-empty">Send your first PHQ-9 in 2 clicks.</p>
          ) : (
            <ul className="ka-rows">
              {pending.map((item) => (
                <li key={item.id}>
                  <span className="ka-avatar">{clientById(item.clientId)?.initials}</span>
                  <div>
                    <strong>{clientById(item.clientId)?.name} · {scales[item.scaleId].shortName}</strong>
                    <small>Sent {formatDate(item.sentOn)} by {item.method}{item.repeat !== "One time" ? ` · repeats ${item.repeat.toLowerCase()}` : ""}</small>
                  </div>
                  <Link className="ka-button ka-button--quiet" href={`/form/${item.scaleId}?client=${item.clientId}`} target="_blank">
                    Open as {clientWord} (demo)
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <Disclaimer />
      </div>

      <dialog ref={sendDialog} className="ka-dialog" aria-labelledby="send-title">
        <form method="dialog" className="ka-dialog__close"><button aria-label="Close">×</button></form>
        {sentLink ? (
          <div className="ka-dialog__body">
            <h2 id="send-title">Ready to send</h2>
            <p>{scales[scaleId].shortName} for {clientById(clientId)?.name}{repeat !== "One time" ? `, repeating ${repeat.toLowerCase()}` : ""}.</p>
            <label className="ka-field">
              <span>Assessment link</span>
              <input readOnly value={sentLink} onFocus={(event) => event.target.select()} />
            </label>
            <div className="ka-dialog__actions">
              <button type="button" className="ka-button" onClick={() => navigator.clipboard?.writeText(sentLink)}>Copy link</button>
              {shareHref(sentLink) && (
                <a className="ka-button ka-button--primary" href={shareHref(sentLink)!} target="_blank" rel="noreferrer">
                  Open {method}
                </a>
              )}
            </div>
          </div>
        ) : (
          <div className="ka-dialog__body">
            <h2 id="send-title">Send an assessment</h2>
            <label className="ka-field">
              <span>{role === "institution" ? "Student" : "Client"}</span>
              <select value={clientId} onChange={(event) => setClientId(event.target.value)}>
                {sampleClients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
              </select>
            </label>
            <label className="ka-field">
              <span>Assessment</span>
              <select value={scaleId} onChange={(event) => setScaleId(event.target.value as ScaleId)}>
                {freeScaleIds.map((id) => <option key={id} value={id}>{scales[id].shortName} · {scales[id].measures}</option>)}
              </select>
            </label>
            <fieldset className="ka-field">
              <legend>Send by</legend>
              <div className="ka-segmented">
                {(["WhatsApp", "Email", "Link"] as Method[]).map((option) => (
                  <label key={option} className={method === option ? "is-active" : undefined}>
                    <input type="radio" name="method" value={option} checked={method === option} onChange={() => setMethod(option)} />
                    {option}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="ka-field">
              <span>Repeat</span>
              <select value={repeat} onChange={(event) => setRepeat(event.target.value)}>
                <option>One time</option>
                <option>Every 2 weeks</option>
                <option>Every 4 weeks</option>
              </select>
            </label>
            {needsGuardianConsent && (
              <label className="ka-check">
                <input type="checkbox" checked={guardianConsent} onChange={(event) => setGuardianConsent(event.target.checked)} />
                <span>Parent or guardian consent has been recorded (required for students under 18).</span>
              </label>
            )}
            <p className="ka-muted ka-small">The {clientWord} gives consent on the form before answering. Answers are visible only to you.</p>
            <div className="ka-dialog__actions">
              <Link className="ka-button" href={`/assessments/live/${scaleId}`}>Complete live instead</Link>
              <button type="button" className="ka-button ka-button--primary" onClick={send} disabled={needsGuardianConsent && !guardianConsent}>
                Create {method === "Link" ? "link" : `${method} message`}
              </button>
            </div>
          </div>
        )}
      </dialog>

      <dialog ref={upgradeDialog} className="ka-dialog" aria-labelledby="upgrade-title">
        <form method="dialog" className="ka-dialog__close"><button aria-label="Close">×</button></form>
        <div className="ka-dialog__body">
          <h2 id="upgrade-title">Upgrade to Pro</h2>
          <ul className="ka-list">
            <li>All Pro scales, including DASS-21, PCL-5, K10, AUDIT and EPDS</li>
            <li>One-click PDF reports: intake, progress, discharge and referral</li>
            <li>Trend charts, custom branding and unlimited clients</li>
          </ul>
          <div className="ka-dialog__actions">
            <form method="dialog"><button className="ka-button">Not now</button></form>
            <button
              type="button"
              className="ka-button ka-button--primary"
              onClick={() => {
                demoActions.setPlan("pro");
                upgradeDialog.current?.close();
              }}
            >
              Switch demo to Pro
            </button>
          </div>
        </div>
      </dialog>
    </WorkspaceShell>
  );
}
