import Link from "next/link";
import { Avatar, Badge, Card, EmptyState, PageHeader, type BadgeTone } from "../ui";
import { Icon } from "../home/icons";
import { formatDateTime, formatShortDate, initialsOf, plural } from "@/app/lib/format";
import { CLIENT_STATUS_LABELS, type ClientListItem, type ClientStatus, type Clinician, type ConsentStatus } from "@/app/lib/practice-types";
import AddClientButton from "./add-client-button";

/**
 * The client directory for the practice database. Filters are a plain GET
 * form so they work without JavaScript and survive a reload or a shared link.
 */

export const STATUS_TONE: Record<ClientStatus, BadgeTone> = { active: "success", discharged: "neutral", archived: "neutral" };
const CONSENT_BADGE: Record<ConsentStatus | "none", { label: string; tone: BadgeTone }> = {
  granted: { label: "Consent on file", tone: "success" },
  pending: { label: "Consent pending", tone: "warning" },
  revoked: { label: "Consent revoked", tone: "danger" },
  none: { label: "No consent", tone: "warning" },
};

export type DirectoryFilters = { q: string; status: ClientStatus | "all"; clinician: string };

export default function ClientDirectory({
  clients,
  filters,
  clinicians,
  canCreate,
  canPickClinician,
  showClinicianColumn,
  people,
  today,
}: {
  clients: ClientListItem[];
  filters: DirectoryFilters;
  clinicians: Clinician[];
  canCreate: boolean;
  canPickClinician: boolean;
  showClinicianColumn: boolean;
  people: { one: string; many: string };
  today: string;
}) {
  const filtered = filters.q !== "" || filters.status !== "active" || filters.clinician !== "";
  const statusHref = (status: DirectoryFilters["status"]) => {
    const params = new URLSearchParams();
    if (filters.q) params.set("q", filters.q);
    if (status !== "active") params.set("status", status);
    if (filters.clinician) params.set("clinician", filters.clinician);
    const query = params.toString();
    return query ? `/clients?${query}` : "/clients";
  };

  return (
    <div className="ka-container">
      <PageHeader
        title={people.many}
        description={`${plural(clients.length, filters.status === "all" ? people.one.toLowerCase() : `${CLIENT_STATUS_LABELS[filters.status].toLowerCase()} ${people.one.toLowerCase()}`)}${filtered && filters.q ? ` matching “${filters.q}”` : ""}`}
        actions={canCreate ? <AddClientButton clinicians={clinicians} canPickClinician={canPickClinician} label={`Add ${people.one.toLowerCase()}`} today={today} /> : null}
      />

      <Card padded={false}>
        <div className="ka-card__toolbar ka-dir-toolbar">
          <nav className="ka-pills" aria-label="Filter by status">
            {(["active", "discharged", "archived", "all"] as const).map((status) => (
              <Link key={status} href={statusHref(status)} className="ka-pill" aria-current={filters.status === status ? "page" : undefined}>
                {status === "all" ? "All" : CLIENT_STATUS_LABELS[status]}
              </Link>
            ))}
          </nav>
          <form className="ka-dir-search" role="search" action="/clients">
            {filters.status !== "active" && <input type="hidden" name="status" value={filters.status} />}
            {showClinicianColumn && clinicians.length > 0 && (
              <label className="ka-dir-select">
                <span className="ka-sr-only">Clinician</span>
                <select name="clinician" defaultValue={filters.clinician}>
                  <option value="">All clinicians</option>
                  {clinicians.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="ka-search">
              <Icon name="search" />
              <span className="ka-sr-only">Search by name, code or phone</span>
              <input className="ka-input" type="search" name="q" defaultValue={filters.q} placeholder="Name, code or phone" maxLength={80} />
            </label>
            <button type="submit" className="ka-btn ka-btn--secondary ka-btn--sm">
              Search
            </button>
          </form>
        </div>

        {clients.length === 0 ? (
          filtered ? (
            <EmptyState icon="search" title={`No ${people.many.toLowerCase()} match`} description="Try a different name, or clear the filters." action={<Link className="ka-link-btn" href="/clients">Clear filters</Link>} />
          ) : (
            <EmptyState
              icon="clients"
              title={`No ${people.many.toLowerCase()} yet`}
              description={canCreate ? `Add your first ${people.one.toLowerCase()} to start their record.` : `${people.many} assigned to you will appear here.`}
            />
          )
        ) : (
          <div className="ka-table-wrap">
            <table className="ka-dtable ka-ctable">
              <thead>
                <tr>
                  <th scope="col">{people.one}</th>
                  {showClinicianColumn && <th scope="col" className="is-hide-sm">Clinician</th>}
                  <th scope="col">Next session</th>
                  <th scope="col" className="is-hide-sm">Last seen</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {clients.map((client) => {
                  const consent = CONSENT_BADGE[client.therapyConsent ?? "none"];
                  return (
                    <tr key={client.id}>
                      <td className="ka-ctable__who">
                        <span className="ka-cell-person">
                          <Avatar initials={initialsOf(client.name)} size="sm" tone={client.status === "active" ? "primary" : "neutral"} />
                          <span className="ka-min0">
                            <Link className="ka-row-link" href={`/clients/${client.id}`}>
                              {client.name}
                            </Link>
                            <span className="ka-row-sub">
                              {client.code}
                              {client.language ? ` · ${client.language}` : ""}
                            </span>
                          </span>
                        </span>
                      </td>
                      {showClinicianColumn && <td className="is-hide-sm">{client.clinicianName ?? <span className="ka-muted">Unassigned</span>}</td>}
                      <td className="ka-ctable__next">
                        <span className="ka-ctable__label">Next </span>
                        {client.nextSessionAt ? formatDateTime(client.nextSessionAt) : <span className="ka-muted">Not booked</span>}
                      </td>
                      <td className="is-hide-sm">{client.lastSessionAt ? formatShortDate(client.lastSessionAt) : <span className="ka-muted">—</span>}</td>
                      <td className="ka-ctable__status">
                        <span className="ka-badge-stack">
                          {client.status !== "active" && <Badge tone={STATUS_TONE[client.status]}>{CLIENT_STATUS_LABELS[client.status]}</Badge>}
                          {client.status === "active" && <Badge tone={consent.tone} dot>{consent.label}</Badge>}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="ka-footnote">
        <Icon name="lock" /> Each {people.one.toLowerCase()} record you open is logged in the practice audit trail.
      </p>
    </div>
  );
}
