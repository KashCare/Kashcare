"use client";

import { useState } from "react";
import { Badge, Card, type BadgeTone } from "../ui";
import { Icon } from "../home/icons";
import { confirmConsentAction, recordConsentAction, revokeConsentAction } from "@/app/clients/consent-actions";
import { CONSENT_LANGUAGE_LABELS, consentLanguages, consentWording, CURRENT_CONSENT_VERSION, type ConsentLanguage } from "@/app/lib/consent-templates";
import { formatDate, formatDateTime } from "@/app/lib/format";
import {
  CONSENT_LABELS,
  CONSENT_METHOD_LABELS,
  type ConsentMethod,
  type ConsentRecord,
  type ConsentStatus,
  type ConsentType,
  type GuardianLink,
} from "@/app/lib/practice-types";
import { ActionDialog } from "./action-dialog";
import { SelectField, TextAreaField } from "./form-controls";

const TYPES = Object.keys(CONSENT_LABELS) as ConsentType[];
const REQUIRED: ConsentType[] = ["therapy", "data_processing"];
const TONE: Record<ConsentStatus | "none", { label: string; tone: BadgeTone }> = {
  granted: { label: "Granted", tone: "success" },
  pending: { label: "Requested", tone: "warning" },
  revoked: { label: "Revoked", tone: "danger" },
  none: { label: "Not recorded", tone: "neutral" },
};

/** The live record for a purpose (pending or granted), else the latest revoked one. */
function currentFor(history: ConsentRecord[], type: ConsentType) {
  const ofType = history.filter((r) => r.type === type);
  return ofType.find((r) => r.status !== "revoked") ?? ofType[0] ?? null;
}

function describe(record: ConsentRecord) {
  const who = record.givenBy === "guardian" ? `by ${record.guardianName ?? "guardian"}` : "by the client";
  if (record.status === "granted") return `${formatDate(record.grantedAt)} · ${record.method ? CONSENT_METHOD_LABELS[record.method] : ""} · ${who}`;
  if (record.status === "pending") return `Requested ${formatDate(record.createdAt)} · to be given ${who}`;
  return `Revoked ${formatDate(record.revokedAt)}${record.revokeReason ? ` · ${record.revokeReason}` : ""}`;
}

export default function ConsentPanel({
  clientId,
  history,
  guardians,
  minor,
  canManage,
}: {
  clientId: string;
  history: ConsentRecord[];
  guardians: GuardianLink[];
  minor: boolean;
  canManage: boolean;
}) {
  return (
    <Card title="Consent" description="Each record keeps the version of the wording that was agreed to." padded={false}>
      <ul className="ka-list">
        {TYPES.map((type) => {
          const record = currentFor(history, type);
          const badge = TONE[record?.status ?? "none"];
          return (
            <li key={type} className="ka-list-row ka-consent-row">
              <Icon name="shield" />
              <span className="ka-min0">
                {CONSENT_LABELS[type]}
                {REQUIRED.includes(type) && !record && <span className="ka-inline-sub"> · required</span>}
                {record && <span className="ka-row-sub">{describe(record)}</span>}
                {canManage && (
                  <span className="ka-consent-row__actions">
                    {record?.status === "pending" && <ConfirmDialog clientId={clientId} record={record} />}
                    {record && record.status !== "revoked" && <RevokeDialog clientId={clientId} record={record} />}
                    {(!record || record.status === "revoked") && <RecordDialog clientId={clientId} type={type} guardians={guardians} minor={minor} />}
                  </span>
                )}
              </span>
              <Badge tone={badge.tone}>{badge.label}</Badge>
            </li>
          );
        })}
      </ul>
      {history.length > 0 && (
        <details className="ka-disclosure ka-consent-history">
          <summary>
            Consent history <span className="ka-muted">({history.length})</span>
          </summary>
          <ol className="ka-list">
            {history.map((r) => (
              <li key={r.id} className="ka-list-row">
                <span className={`ka-timeline__dot${r.status === "granted" ? " is-current" : ""}`} aria-hidden="true" />
                <span className="ka-min0">
                  <strong>
                    {CONSENT_LABELS[r.type]} · {TONE[r.status].label.toLowerCase()}
                  </strong>
                  <span className="ka-row-sub">
                    {describe(r)} · wording {r.templateVersion ?? "not recorded"}
                    {r.language !== "en" ? ` (${CONSENT_LANGUAGE_LABELS[r.language]})` : ""} · recorded by {r.recordedByName ?? "—"} on {formatDateTime(r.createdAt)}
                  </span>
                </span>
                <span />
              </li>
            ))}
          </ol>
        </details>
      )}
    </Card>
  );
}

function Wording({ version, language }: { version: string | null; language: ConsentLanguage }) {
  const wording = consentWording(version, language) ?? consentWording(version, "en");
  if (!wording) return null;
  return (
    <div className="ka-consent-wording" lang={language}>
      <strong>{wording.title}</strong>
      <p>{wording.summary}</p>
      <ul>
        {wording.points.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
      <small className="ka-muted" lang="en">
        Wording {version}
        {language !== "en" ? ` (${CONSENT_LANGUAGE_LABELS[language]})` : ""}. Sample text: review it with your legal adviser before use.
      </small>
    </div>
  );
}

function MethodField({ error }: { error?: string }) {
  return (
    <SelectField label="How was consent given?" name="method" defaultValue="" error={error}>
      <option value="" disabled>
        Choose one
      </option>
      {(Object.keys(CONSENT_METHOD_LABELS) as ConsentMethod[]).map((method) => (
        <option key={method} value={method}>
          {CONSENT_METHOD_LABELS[method]}
        </option>
      ))}
    </SelectField>
  );
}

function Acknowledge({ error, who }: { error?: string; who: string }) {
  return (
    <div>
      <label className="ka-check">
        <input type="checkbox" name="acknowledged" aria-invalid={Boolean(error) || undefined} />
        <span>I explained this wording and {who} agreed to it.</span>
      </label>
      {error && <small className="ka-field__error">{error}</small>}
    </div>
  );
}

function RecordDialog({ clientId, type, guardians, minor }: { clientId: string; type: ConsentType; guardians: GuardianLink[]; minor: boolean }) {
  return (
    <ActionDialog
      label="Record"
      title={`Record consent: ${CONSENT_LABELS[type].toLowerCase()}`}
      action={recordConsentAction}
      hidden={{ clientId, type }}
      submitLabel="Save"
      variant="ghost"
      size="lg"
    >
      {(errors) => <RecordFields errors={errors} type={type} guardians={guardians} minor={minor} />}
    </ActionDialog>
  );
}

function RecordFields({ errors, type, guardians, minor }: { errors: Record<string, string>; type: ConsentType; guardians: GuardianLink[]; minor: boolean }) {
  const [status, setStatus] = useState<"granted" | "pending">("granted");
  const [givenBy, setGivenBy] = useState<"client" | "guardian">(minor ? "guardian" : "client");
  const eligible = guardians.filter((g) => g.hasLegalAuthority);
  const version = CURRENT_CONSENT_VERSION[type];
  const languages = consentLanguages(version);
  const [language, setLanguage] = useState<ConsentLanguage>("en");

  return (
    <>
      {languages.length > 1 && (
        <SelectField label="Language shown to the client" name="language" value={language} onChange={(e) => setLanguage(e.target.value as ConsentLanguage)}>
          {languages.map((l) => (
            <option key={l} value={l}>
              {CONSENT_LANGUAGE_LABELS[l]}
            </option>
          ))}
        </SelectField>
      )}
      <Wording version={version} language={language} />
      <fieldset className="ka-fieldset">
        <legend>Status</legend>
        <div className="ka-role-options">
          <label className="ka-role-option">
            <input type="radio" name="status" value="granted" checked={status === "granted"} onChange={() => setStatus("granted")} />
            <span>
              <strong>Agreed now</strong>
              <small>Consent has been given.</small>
            </span>
          </label>
          <label className="ka-role-option">
            <input type="radio" name="status" value="pending" checked={status === "pending"} onChange={() => setStatus("pending")} />
            <span>
              <strong>Requested</strong>
              <small>Shared and awaiting agreement.</small>
            </span>
          </label>
        </div>
      </fieldset>
      <fieldset className="ka-fieldset">
        <legend>Given by</legend>
        {minor ? (
          <p className="ka-row-sub">This client is under 18, so a parent or guardian with legal authority gives consent.</p>
        ) : (
          <div className="ka-role-options">
            <label className="ka-role-option">
              <input type="radio" name="givenBy" value="client" checked={givenBy === "client"} onChange={() => setGivenBy("client")} />
              <span>
                <strong>The client</strong>
              </span>
            </label>
            <label className="ka-role-option">
              <input type="radio" name="givenBy" value="guardian" checked={givenBy === "guardian"} onChange={() => setGivenBy("guardian")} />
              <span>
                <strong>A guardian</strong>
              </span>
            </label>
          </div>
        )}
        {minor && <input type="hidden" name="givenBy" value="guardian" />}
      </fieldset>
      {givenBy === "guardian" &&
        (eligible.length ? (
          <SelectField label="Guardian" name="guardianId" defaultValue={eligible.length === 1 ? eligible[0].guardianId : ""} error={errors.guardianId}>
            <option value="">Choose a guardian</option>
            {eligible.map((g) => (
              <option key={g.guardianId} value={g.guardianId}>
                {g.name} ({g.relationship})
              </option>
            ))}
          </SelectField>
        ) : (
          <p className="ka-inline-error" role="alert">
            Add a parent or guardian with legal authority (under Guardians) before recording consent.
          </p>
        ))}
      {status === "granted" && (
        <>
          <MethodField error={errors.method} />
          <Acknowledge error={errors.acknowledged} who={givenBy === "guardian" ? "the guardian" : "the client"} />
        </>
      )}
    </>
  );
}

function ConfirmDialog({ clientId, record }: { clientId: string; record: ConsentRecord }) {
  return (
    <ActionDialog
      label="Mark as agreed"
      title={`Record agreement: ${CONSENT_LABELS[record.type].toLowerCase()}`}
      action={confirmConsentAction}
      hidden={{ clientId, consentId: record.id }}
      submitLabel="Save"
      variant="ghost"
      size="lg"
    >
      {(errors) => (
        <>
          <Wording version={record.templateVersion} language={record.language} />
          <MethodField error={errors.method} />
          <Acknowledge error={errors.acknowledged} who={record.givenBy === "guardian" ? (record.guardianName ?? "the guardian") : "the client"} />
        </>
      )}
    </ActionDialog>
  );
}

function RevokeDialog({ clientId, record }: { clientId: string; record: ConsentRecord }) {
  return (
    <ActionDialog
      label="Revoke"
      title={`Revoke consent: ${CONSENT_LABELS[record.type].toLowerCase()}?`}
      description="Revoking is final and recorded in the audit trail. If the client agrees again later, record a new consent."
      action={revokeConsentAction}
      hidden={{ clientId, consentId: record.id }}
      submitLabel="Revoke consent"
      variant="ghost"
      danger
    >
      {(errors) => <TextAreaField label="Reason" name="reason" error={errors.reason} maxLength={500} required hint="For example: “Client withdrew consent by phone on 3 Dec.”" />}
    </ActionDialog>
  );
}
