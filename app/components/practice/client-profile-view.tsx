"use client";

import Link from "next/link";
import { Avatar, Badge, Card, EmptyState, type BadgeTone } from "../ui";
import { Icon } from "../home/icons";
import { addGuardianAction, clientLifecycleAction, openEpisodeAction, updateClientAction } from "@/app/clients/actions";
import { ageFrom, formatDate, formatDateTime, initialsOf, plural } from "@/app/lib/format";
import {
  CLIENT_STATUS_LABELS,
  CONSENT_LABELS,
  EPISODE_STATUS_LABELS,
  type ClientProfileData,
  type ConsentType,
  type EpisodeStatus,
} from "@/app/lib/practice-types";
import { ActionDialog } from "./action-dialog";
import ConsentPanel from "./consent-panel";
import { ExportDataDialog, LogRequestDialog } from "./data-rights-controls";
import { ClientFields } from "./client-fields";
import { TextAreaField, TextField } from "./form-controls";

const EPISODE_TONE: Record<EpisodeStatus, BadgeTone> = { open: "success", on_hold: "warning", closed: "neutral" };
const REQUIRED_CONSENTS: ConsentType[] = ["therapy", "data_processing"];

function displayName(c: ClientProfileData["client"]) {
  return [c.preferredName || c.firstName, c.lastName].filter(Boolean).join(" ");
}

export default function ClientProfileView({ data, today }: { data: ClientProfileData; today: string }) {
  const { client, permissions, episodes, guardians, consents } = data;
  const name = displayName(client);
  const age = ageFrom(client.dateOfBirth, today);
  const minor = age !== null && age < 18;
  const hidden = { clientId: client.id };
  const activeEpisodes = episodes.filter((e) => e.status !== "closed");
  const missingConsent = REQUIRED_CONSENTS.filter((type) => consents[type] !== "granted");

  return (
    <div className="ka-container">
      <nav className="ka-breadcrumb" aria-label="Breadcrumb">
        <Link href="/clients">
          <Icon name="chevron-left" /> Clients
        </Link>
      </nav>

      <header className="ka-client-head">
        <Avatar initials={initialsOf(name)} size="lg" tone={client.status === "active" ? "primary" : "neutral"} />
        <div className="ka-client-head__main">
          <h1>{name}</h1>
          <p className="ka-client-head__meta">
            <span className="ka-num">{client.code}</span>
            {age !== null && <span>{age} yrs{minor ? " · minor" : ""}</span>}
            <span>{data.clinicianName ? `With ${data.clinicianName}` : "No clinician assigned"}</span>
            <span>{data.nextSessionAt ? `Next session ${formatDateTime(data.nextSessionAt)}` : "No session booked"}</span>
          </p>
          <div className="ka-button-row">
            <Badge tone={client.status === "active" ? "success" : "neutral"} dot>
              {CLIENT_STATUS_LABELS[client.status]}
            </Badge>
            {missingConsent.length > 0 && client.status === "active" && (
              <Badge tone="warning">{missingConsent.map((t) => CONSENT_LABELS[t]).join(" and ")} consent needed</Badge>
            )}
          </div>
        </div>
        <div className="ka-button-row ka-client-head__actions">
          {permissions.openEpisode && (
            <ActionDialog
              label="Open episode"
              title="Open a new episode of care"
              description="An episode groups the intake, notes and plan for one period of care. You'll be its primary clinician."
              action={openEpisodeAction}
              hidden={hidden}
              submitLabel="Open episode"
              icon="plus"
              variant="primary"
            >
              {(errors) => (
                <>
                  <TextField label="Start date" name="startDate" type="date" defaultValue={today} error={errors.startDate} required />
                  <TextAreaField label="Presenting concern" name="presentingConcern" error={errors.presentingConcern} optional hint="A short working summary. Keep detail for the intake." maxLength={2000} />
                </>
              )}
            </ActionDialog>
          )}
          {permissions.edit && (
            <ActionDialog label="Edit details" title="Edit client details" action={updateClientAction} hidden={hidden} submitLabel="Save changes" icon="edit" size="lg">
              {(errors) => <ClientFields errors={errors} client={client} clinicians={data.clinicians} showClinician={permissions.assignClinician} today={today} />}
            </ActionDialog>
          )}
          {permissions.discharge && client.status === "active" && (
            <LifecycleDialog
              action="discharge"
              label="Discharge"
              clientId={client.id}
              description={activeEpisodes.length ? "Close each open episode first, with its discharge summary. Then discharge the client." : "The client stays on record and can be reactivated later."}
            />
          )}
          {permissions.archive && (
            <LifecycleDialog
              action="archive"
              label="Archive"
              clientId={client.id}
              description="Archiving hides the client from the active list. Nothing is deleted, and you can reactivate them."
            />
          )}
          {permissions.reactivate && <LifecycleDialog action="reactivate" label="Reactivate" clientId={client.id} description="The client returns to the active list." />}
        </div>
      </header>

      {client.erasureRequestedAt ? (
        <p className="ka-banner ka-erasure-note" role="status">
          <Icon name="lock" />
          {`Erasure requested on ${formatDate(client.erasureRequestedAt)}. Contact details have been removed and this record is read-only. Clinical records are kept until ${formatDate(client.retainUntil)}, then erased.`}
        </p>
      ) : client.status !== "active" && (
        <p className="ka-banner" role="status">
          <Icon name="lock" />
          {client.status === "archived"
            ? `Archived on ${formatDate(client.archivedAt)}. Records are kept read-only until the client is reactivated.`
            : `Discharged on ${formatDate(client.dischargedAt)}. Reactivate to open a new episode.`}
        </p>
      )}

      <div className="ka-split ka-split--wide ka-client-layout">
        <div className="ka-stack">
          <Card title="Episodes of care" description="Each episode holds its own intake, notes and history." padded={false}>
            {episodes.length === 0 ? (
              <EmptyState
                icon="notes"
                title="No episodes yet"
                description={permissions.openEpisode ? "Open an episode to start the intake." : "The client's clinician opens the first episode."}
              />
            ) : (
              <ul className="ka-list">
                {episodes.map((e) => (
                  <li key={e.id} className="ka-list-row">
                    <Icon name="notes" />
                    <span className="ka-min0">
                      {e.canOpen ? (
                        <Link className="ka-row-link" href={`/clients/${client.id}/episodes/${e.id}`}>
                          Episode from {formatDate(e.startDate)}
                        </Link>
                      ) : (
                        <strong>Episode from {formatDate(e.startDate)}</strong>
                      )}
                      <span className="ka-row-sub">
                        {e.clinicianName ?? "Clinician"}
                        {e.endDate ? ` · ended ${formatDate(e.endDate)}` : ""}
                        {e.unsignedNotes ? ` · ${plural(e.unsignedNotes, "unsigned note")}` : ""}
                        {!e.canOpen ? " · care team only" : ""}
                      </span>
                    </span>
                    <Badge tone={EPISODE_TONE[e.status]}>{EPISODE_STATUS_LABELS[e.status]}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card
            title={minor ? "Parents and guardians" : "Guardians"}
            description={minor ? "Clients under 18 need a guardian with legal authority to give consent." : "Optional for adult clients."}
            action={
              permissions.edit && client.status === "active" ? (
                <ActionDialog label="Add guardian" title="Add a parent or guardian" action={addGuardianAction} hidden={hidden} submitLabel="Add guardian" icon="plus">
                  {(errors) => (
                    <>
                      <div className="ka-form-grid">
                        <TextField label="Full name" name="fullName" error={errors.fullName} required />
                        <TextField label="Relationship" name="relationship" error={errors.relationship} placeholder="e.g. Mother" required />
                        <TextField label="Phone" name="phone" type="tel" inputMode="tel" error={errors.phone} optional />
                        <TextField label="Email" name="email" type="email" error={errors.email} optional />
                      </div>
                      <label className="ka-check">
                        <input type="checkbox" name="hasLegalAuthority" defaultChecked={minor} />
                        <span>
                          Has legal authority to consent for this client
                          <small className="ka-row-sub">For example a parent or court-appointed guardian.</small>
                        </span>
                      </label>
                    </>
                  )}
                </ActionDialog>
              ) : null
            }
            padded={false}
          >
            {guardians.length === 0 ? (
              <EmptyState icon="team" title="No guardians added" description={minor ? "Add a parent or guardian before recording consent." : undefined} />
            ) : (
              <ul className="ka-list">
                {guardians.map((g) => (
                  <li key={g.linkId} className="ka-list-row">
                    <Avatar initials={initialsOf(g.name)} size="sm" tone="neutral" />
                    <span className="ka-min0">
                      <strong>{g.name}</strong>
                      <span className="ka-row-sub">{[g.relationship, g.phone, g.email].filter(Boolean).join(" · ")}</span>
                    </span>
                    {g.hasLegalAuthority ? <Badge tone="info">Can consent</Badge> : <span />}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="ka-stack">
          <ConsentPanel clientId={client.id} history={data.consentHistory} guardians={guardians} minor={minor} canManage={permissions.manageConsent} />

          <Card title="Details" padded>
            <dl className="ka-details">
              <Detail label="Date of birth" value={client.dateOfBirth ? formatDate(client.dateOfBirth) : null} />
              <Detail label="Gender" value={client.gender} />
              <Detail label="Phone" value={client.phone} />
              <Detail label="Email" value={client.email} />
              <Detail label="Language" value={client.preferredLanguage} />
              <Detail label="Referred by" value={client.referralSource} />
              <Detail label="Added" value={formatDate(client.createdAt)} />
            </dl>
          </Card>

          <Card title="Emergency contact" padded>
            {client.emergencyContactName ? (
              <dl className="ka-details">
                <Detail label="Name" value={client.emergencyContactName} />
                <Detail label="Relationship" value={client.emergencyContactRelation} />
                <Detail label="Phone" value={client.emergencyContactPhone} />
              </dl>
            ) : (
              <p className="ka-muted">None recorded.{permissions.edit ? " Add one from Edit details." : ""}</p>
            )}
          </Card>

          {(permissions.exportData || permissions.logRequest) && (
            <Card title="Data rights" description="Requests from the client about their personal data: a copy, a correction, erasure or a grievance." padded>
              <div className="ka-button-row">
                {permissions.exportData && <ExportDataDialog clientId={client.id} clinical={data.episodes.some((e) => e.canOpen)} />}
                {permissions.logRequest && !client.erasureRequestedAt && (
                  <LogRequestDialog clients={[]} today={today} client={{ id: client.id, name }} label="Log a request" variant="secondary" />
                )}
              </div>
              <Link className="ka-link-btn" href={`/data-requests?status=all&client=${client.id}`}>
                <Icon name="shield" /> Requests for this client
              </Link>
            </Card>
          )}

          {permissions.viewAudit && (
            <Card title="Access history" description="Who has viewed or changed this record, from the practice audit log." padded>
              <Link className="ka-link-btn" href={`/audit?client=${client.id}`}>
                <Icon name="lock" /> Open access history
              </Link>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value || <span className="ka-muted">—</span>}</dd>
    </div>
  );
}

function LifecycleDialog({
  action,
  label,
  clientId,
  description,
}: {
  action: "archive" | "discharge" | "reactivate";
  label: string;
  clientId: string;
  description: string;
}) {
  return (
    <ActionDialog
      label={label}
      title={`${label} this client?`}
      description={description}
      action={clientLifecycleAction}
      hidden={{ clientId, action }}
      submitLabel={label}
      variant="ghost"
      danger={action === "archive"}
    >
      {(errors) => (
        <TextAreaField
          label="Reason"
          name="reason"
          error={errors.reason}
          hint="Kept in the audit trail. Avoid clinical detail here."
          maxLength={500}
          required
        />
      )}
    </ActionDialog>
  );
}
