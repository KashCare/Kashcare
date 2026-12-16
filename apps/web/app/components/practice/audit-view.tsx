import Link from "next/link";
import { Badge, Card, EmptyState, PageHeader, type BadgeTone } from "../ui";
import { Icon } from "../home/icons";
import { auditQuery } from "@/app/lib/audit-filters";
import { formatDateTime } from "@/app/lib/format";
import { ROLE_LABELS, isRole } from "@/app/lib/permissions";
import { AUDIT_ACTION_LABELS, AUDIT_ENTITY_LABELS, type AuditAction, type AuditEvent, type AuditFilters, type Clinician } from "@/app/lib/practice-types";

/**
 * The practice audit log. Shows who did what to which record and when;
 * never the content of a record. Filters are a plain GET form.
 */

const ACTION_TONE: Partial<Record<AuditAction, BadgeTone>> = {
  read: "neutral",
  create: "success",
  update: "info",
  delete: "danger",
  revoke: "danger",
  export: "warning",
  sign: "primary",
  transfer: "accent",
  login: "neutral",
};

const COMMON_ENTITIES = ["clients", "episodes", "notes", "consents", "assessment_results", "treatment_plans", "treatment_goals", "sessions", "invoices", "payments", "tenant_memberships", "invitations", "audit_events", "auth_session"];

export const PAGE_SIZE = 50;

export default function AuditView({
  events,
  filters,
  members,
  clientLabel,
}: {
  events: AuditEvent[];
  filters: AuditFilters;
  members: Clinician[];
  clientLabel: string | null;
}) {
  const hasMore = events.length === PAGE_SIZE;
  const exportHref = `/audit/export?${auditQuery(filters, { before: null })}`;

  return (
    <div className="ka-container">
      <PageHeader
        title="Audit log"
        description="Every time someone in the practice opens, changes, signs, revokes or exports a record. Shows who and when, never the record's content."
        actions={
          <a className="ka-btn ka-btn--secondary ka-btn--md" href={exportHref} download>
            <Icon name="download" />
            <span>Export CSV</span>
          </a>
        }
      />

      <Card padded>
        <form className="ka-audit-filters" action="/audit" role="search" aria-label="Filter the audit log">
          {filters.client && <input type="hidden" name="client" value={filters.client} />}
          <label className="ka-field">
            <span className="ka-field__label">From</span>
            <input type="date" name="from" defaultValue={filters.from} />
          </label>
          <label className="ka-field">
            <span className="ka-field__label">To</span>
            <input type="date" name="to" defaultValue={filters.to} />
          </label>
          <label className="ka-field">
            <span className="ka-field__label">Person</span>
            <select name="actor" defaultValue={filters.actor}>
              <option value="">Anyone</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <label className="ka-field">
            <span className="ka-field__label">Action</span>
            <select name="action" defaultValue={filters.action}>
              <option value="">Any action</option>
              {(Object.keys(AUDIT_ACTION_LABELS) as AuditAction[]).map((a) => (
                <option key={a} value={a}>
                  {AUDIT_ACTION_LABELS[a]}
                </option>
              ))}
            </select>
          </label>
          <label className="ka-field">
            <span className="ka-field__label">Record type</span>
            <select name="entity" defaultValue={filters.entity}>
              <option value="">Any record</option>
              {COMMON_ENTITIES.map((e) => (
                <option key={e} value={e}>
                  {AUDIT_ENTITY_LABELS[e] ?? e}
                </option>
              ))}
            </select>
          </label>
          <div className="ka-audit-filters__actions">
            <button type="submit" className="ka-btn ka-btn--primary ka-btn--md">
              <span>Apply</span>
            </button>
            <Link className="ka-link-btn" href="/audit">
              Clear
            </Link>
          </div>
        </form>
        {filters.client && (
          <p className="ka-audit-scope">
            <Icon name="clients" /> Showing events for <strong>{clientLabel ?? "one client"}</strong>.{" "}
            <Link className="ka-link-btn" href={`/audit?${auditQuery(filters, { client: "", before: null })}`}>
              Show all clients
            </Link>
          </p>
        )}
      </Card>

      <Card padded={false}>
        {events.length === 0 ? (
          <EmptyState icon="lock" title="No events match" description="Try a wider date range or fewer filters." />
        ) : (
          <div className="ka-table-wrap">
            <table className="ka-dtable ka-audit-table">
              <caption className="ka-sr-only">Audit events, newest first</caption>
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Person</th>
                  <th scope="col">Action</th>
                  <th scope="col">Record</th>
                  <th scope="col" className="is-hide-sm">Details</th>
                </tr>
              </thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id}>
                    <td className="ka-num">{formatDateTime(e.occurredAt)}</td>
                    <td>
                      {e.actorName ?? (e.actorId ? "Former member" : "System")}
                      {e.actorRoles.length > 0 && <span className="ka-row-sub">{e.actorRoles.filter(isRole).map((r) => ROLE_LABELS[r]).join(", ")}</span>}
                    </td>
                    <td>
                      <Badge tone={ACTION_TONE[e.action] ?? "neutral"}>{AUDIT_ACTION_LABELS[e.action]}</Badge>
                    </td>
                    <td>
                      {AUDIT_ENTITY_LABELS[e.entityType] ?? e.entityType}
                      {e.clientId && (
                        <span className="ka-row-sub">
                          <Link className="ka-row-link" href={`/audit?${auditQuery(filters, { client: e.clientId, before: null })}`}>
                            {e.clientCode ?? "Client"}
                          </Link>
                        </span>
                      )}
                    </td>
                    <td className="is-hide-sm ka-audit-details">
                      {e.reason && <span>Reason: {e.reason}</span>}
                      {e.changedFields.length > 0 && <span className="ka-row-sub">Fields: {e.changedFields.join(", ")}</span>}
                      {!e.reason && e.changedFields.length === 0 && <span className="ka-muted">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {hasMore && (
          <p className="ka-card__more">
            <Link className="ka-link-btn" href={`/audit?${auditQuery(filters, { before: events[events.length - 1].id })}`}>
              Older events <Icon name="chevron-right" />
            </Link>
          </p>
        )}
      </Card>
      <p className="ka-footnote">
        <Icon name="lock" /> Viewing and exporting this log is itself recorded. {"The log can't be edited or deleted."}
      </p>
    </div>
  );
}
