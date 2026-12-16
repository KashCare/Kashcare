import Link from "next/link";
import { Badge, Card, EmptyState, PageHeader, type BadgeTone } from "../ui";
import { Icon } from "../home/icons";
import { ApplyErasureDialog, CloseRequestDialog, CompleteErasureDialog, LogRequestDialog, PrivacySettingsForm } from "./data-rights-controls";
import { formatDate, formatDateTime } from "@/app/lib/format";
import { CONSENT_LANGUAGE_LABELS, type ConsentLanguage } from "@/app/lib/consent-templates";
import { privacyNotice, type PrivacyContact } from "@/app/lib/privacy-notice";
import {
  DATA_REQUEST_KIND_LABELS,
  DATA_REQUEST_STATUS_LABELS,
  DATA_REQUEST_VIA_LABELS,
  REQUESTER_RELATION_LABELS,
  type DataRequest,
  type DataRequestsPageData,
  type PrivacySettings,
} from "@/app/lib/practice-types";

const STATUS_TONE: Record<DataRequest["status"], BadgeTone> = { open: "warning", completed: "success", declined: "neutral" };

export function PrivacyNav({ active }: { active: "requests" | "settings" }) {
  return (
    <nav className="ka-pills ka-schedule-nav" aria-label="Privacy sections">
      <Link href="/data-requests" className="ka-pill" aria-current={active === "requests" ? "page" : undefined}>
        Data requests
      </Link>
      <Link href="/data-requests/settings" className="ka-pill" aria-current={active === "settings" ? "page" : undefined}>
        Privacy settings
      </Link>
    </nav>
  );
}

function FilterNav({ filter, clientId }: { filter: DataRequestsPageData["filter"]; clientId: string | null }) {
  const href = (f: string) => `/data-requests?${new URLSearchParams({ status: f, ...(clientId ? { client: clientId } : {}) })}`;
  return (
    <nav className="ka-segmented-links" aria-label="Show requests">
      {(["open", "closed", "all"] as const).map((f) => (
        <Link key={f} href={href(f)} aria-current={f === filter ? "page" : undefined}>
          {f === "open" ? "Open" : f === "closed" ? "Closed" : "All"}
        </Link>
      ))}
    </nav>
  );
}

export function DataRequestsView({ data, today, retentionYears }: { data: DataRequestsPageData; today: string; retentionYears: number }) {
  const overdue = data.requests.filter((r) => r.status === "open" && r.respondBy < today).length;
  return (
    <div className="ka-container">
      <PageHeader
        title="Privacy"
        description="Requests from clients about their personal data, and how long records are kept. Every view and change is recorded in the audit log."
        actions={<LogRequestDialog clients={data.clients} today={today} />}
      />
      <PrivacyNav active="requests" />

      {data.missingContact && (
        <p className="ka-banner ka-banner--warning" role="status">
          <Icon name="alert" />
          <span>
            Add a grievance officer in{" "}
            <Link href="/data-requests/settings" className="ka-link">
              Privacy settings
            </Link>{" "}
            so clients know who to contact about their data.
          </span>
        </p>
      )}

      <Card
        title={data.client ? `Requests for ${data.client.code}` : "Data requests"}
        description={overdue ? `${overdue} open ${overdue === 1 ? "request is" : "requests are"} past the reply date.` : "Aim to reply within 30 days of receiving a request."}
        action={<FilterNav filter={data.filter} clientId={data.client?.id ?? null} />}
        padded={false}
      >
        {data.client && (
          <p className="ka-card__note">
            <Link href="/data-requests" className="ka-link">
              Show every client
            </Link>
          </p>
        )}
        {data.requests.length === 0 ? (
          <EmptyState
            icon="shield"
            title={data.filter === "open" ? "No open requests" : "No requests"}
            description="When a client asks for a copy of their data, a correction or erasure, or raises a grievance, log it here so it's answered on time."
          />
        ) : (
          <ul className="ka-list">
            {data.requests.map((r) => (
              <RequestRow key={r.id} request={r} today={today} canAdmin={data.canAdmin} retentionYears={retentionYears} />
            ))}
          </ul>
        )}
      </Card>

      {data.holds && data.holds.length > 0 && (
        <Card title="Records held after erasure" description="Contact details are already removed. Clinical records are erased once the retention period ends." padded={false}>
          <ul className="ka-list">
            {data.holds.map((h) => (
              <li key={h.clientId} className="ka-list-row">
                <Icon name="lock" />
                <span className="ka-min0">
                  <strong className="ka-num">{h.clientCode}</strong>
                  <span className="ka-row-sub">
                    Erasure requested {formatDate(h.erasureRequestedAt)} · keep until {formatDate(h.retainUntil)}
                  </span>
                </span>
                {h.due ? <CompleteErasureDialog hold={h} /> : <Badge tone="neutral">Held</Badge>}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function RequestRow({ request: r, today, canAdmin, retentionYears }: { request: DataRequest; today: string; canAdmin: boolean; retentionYears: number }) {
  const late = r.status === "open" && r.respondBy < today;
  return (
    <li className="ka-list-row ka-dr-row">
      <span className="ka-dr-row__ref">
        <strong className="ka-num">{r.reference}</strong>
        <small>{DATA_REQUEST_KIND_LABELS[r.kind]}</small>
      </span>
      <span className="ka-min0">
        <strong>
          {r.clientId ? (
            <Link className="ka-row-link" href={`/clients/${r.clientId}`}>
              {r.clientName} <span className="ka-num ka-muted">({r.clientCode})</span>
            </Link>
          ) : (
            "Not about a particular client"
          )}
        </strong>
        <span className="ka-row-sub">
          From {r.requesterName} ({REQUESTER_RELATION_LABELS[r.requesterRelation].toLowerCase()}) · {DATA_REQUEST_VIA_LABELS[r.receivedVia].toLowerCase()} on {formatDate(r.receivedOn)}
          {r.contact ? ` · reply to ${r.contact}` : ""}
        </span>
        <span className="ka-dr-row__summary">{r.summary}</span>
        {r.outcome && (
          <span className="ka-row-sub">
            {DATA_REQUEST_STATUS_LABELS[r.status]} {r.closedAt ? formatDateTime(r.closedAt) : ""}
            {r.closedByName ? ` by ${r.closedByName}` : ""}: {r.outcome}
          </span>
        )}
        {r.status === "open" && (
          <span className="ka-button-row ka-dr-row__actions">
            {r.kind === "erasure" && canAdmin && !r.clientRestricted && <ApplyErasureDialog request={r} retentionYears={retentionYears} />}
            {r.kind === "erasure" && !canAdmin && <span className="ka-row-sub">An owner or clinic admin applies erasure requests.</span>}
            <CloseRequestDialog request={r} />
          </span>
        )}
      </span>
      <span className="ka-dr-row__status">
        <Badge tone={late ? "danger" : STATUS_TONE[r.status]}>{late ? "Overdue" : DATA_REQUEST_STATUS_LABELS[r.status]}</Badge>
        {r.status === "open" && <small className={late ? "ka-text-danger" : "ka-muted"}>Reply by {formatDate(r.respondBy)}</small>}
      </span>
    </li>
  );
}

export function NoticePreview({ contact, language }: { contact: PrivacyContact; language: ConsentLanguage }) {
  const notice = privacyNotice(contact, language);
  return (
    <div className="ka-privacy-notice" lang={language}>
      <h3>{notice.title}</h3>
      <p>{notice.intro}</p>
      {notice.sections.map((s) => (
        <section key={s.heading}>
          <h4>{s.heading}</h4>
          <ul>
            {s.body.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function PrivacySettingsView({ settings, contact, origin, canEdit }: { settings: PrivacySettings; contact: PrivacyContact; origin: string; canEdit: boolean }) {
  const url = `${origin}/book/${settings.practiceSlug}/privacy`;
  return (
    <div className="ka-container">
      <PageHeader title="Privacy" description="Who clients contact about their data, how long records are kept, and the privacy notice clients see." />
      <PrivacyNav active="settings" />
      <div className="ka-stack">
        <Card title="Privacy settings" description={canEdit ? undefined : "Only owners and clinic admins can change these."} padded>
          {canEdit ? (
            <PrivacySettingsForm settings={settings} />
          ) : (
            <dl className="ka-details">
              <div>
                <dt>Grievance officer</dt>
                <dd>{settings.officer ?? <span className="ka-muted">Not set</span>}</dd>
              </div>
              <div>
                <dt>Contact</dt>
                <dd>{[settings.email, settings.phone].filter(Boolean).join(" · ") || <span className="ka-muted">Not set</span>}</dd>
              </div>
              <div>
                <dt>Records kept for</dt>
                <dd>{settings.retentionYears} years after last contact</dd>
              </div>
            </dl>
          )}
        </Card>
        <Card title="Privacy notice" description="What clients read before they agree to the data consent. It updates with your settings." padded>
          <p className="ka-small ka-notice-link">
            {settings.bookingLive ? (
              <>
                Public link:{" "}
                <a className="ka-link ka-mono" href={url} target="_blank" rel="noreferrer">
                  {url}
                </a>
              </>
            ) : (
              <span className="ka-muted">The public link works once a booking page is turned on (Schedule → Hours &amp; booking page). You can print or share this text meanwhile.</span>
            )}
          </p>
          <div className="ka-notice-grid">
            {(["en", "hi"] as const).map((lang) => (
              <section key={lang} aria-label={CONSENT_LANGUAGE_LABELS[lang]}>
                <p className="ka-eyebrow">{CONSENT_LANGUAGE_LABELS[lang]}</p>
                <NoticePreview contact={contact} language={lang} />
              </section>
            ))}
          </div>
          <p className="ka-muted ka-small">Sample wording. Review it, and the Hindi translation, with your legal adviser before relying on it.</p>
        </Card>
      </div>
    </div>
  );
}
