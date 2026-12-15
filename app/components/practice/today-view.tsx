import Link from "next/link";
import { Avatar, Badge, Button, Card, EmptyState, PageHeader, StatCard, type BadgeTone } from "../ui";
import { Icon } from "../home/icons";
import { formatDay, formatShortDate, formatTime, initialsOf, plural, rupeesFromPaise } from "@/app/lib/format";
import { CONSENT_LABELS, type SessionMode, type SessionStatus, type TodayData } from "@/app/lib/practice-types";

/**
 * The Today page for the practice database. Pure presentation: the data is
 * loaded (and permission-filtered) by getToday() on the server.
 */

const MODE_LABELS: Record<SessionMode, string> = { in_person: "In person", video: "Video", phone: "Phone" };
const SESSION_STATUS: Record<SessionStatus, { label: string; tone: BadgeTone }> = {
  scheduled: { label: "Scheduled", tone: "info" },
  completed: { label: "Completed", tone: "success" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  no_show: { label: "No-show", tone: "warning" },
  rescheduled: { label: "Rescheduled", tone: "neutral" },
};

function greeting(name: string | null, now: Date) {
  const hour = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }).format(now));
  const part = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  // "Dr. Mehr Example" -> "Dr. Mehr"; "Mehr Example" -> "Mehr".
  const words = name?.trim().split(/\s+/) ?? [];
  const short = /^(dr|prof|mr|mrs|ms|mx)\.?$/i.test(words[0] ?? "") ? words.slice(0, 2).join(" ") : words[0];
  return short ? `${part}, ${short}` : part;
}

const episodeHref = (clientId: string, episodeId: string | null) => (episodeId ? `/clients/${clientId}/episodes/${episodeId}` : `/clients/${clientId}`);

/** `now` comes from the page, after its request-time reads, so prerendering stays stable. */
/** Missing notes open a new note for that session; drafts open the episode's notes. */
function queueHref(n: TodayData["noteQueue"] extends (infer T)[] | null ? T : never) {
  if (!n.episodeId) return `/clients/${n.clientId}`;
  const base = `/clients/${n.clientId}/episodes/${n.episodeId}`;
  return n.state === "missing" && n.sessionId ? `${base}/notes/new?session=${n.sessionId}` : `${base}?tab=notes`;
}

export default function TodayView({ data, now }: { data: TodayData; now: Date }) {
  const { sessions, noteQueue, backlog, consentGaps, followUps, overdueInvoices } = data;
  const upcoming = sessions.filter((s) => s.status === "scheduled");
  const overdueNotes = noteQueue?.filter((n) => n.overdue).length ?? 0;
  const showAllClinicians = backlog !== null || noteQueue === null;

  return (
    <div className="ka-container">
      <PageHeader
        eyebrow={formatDay(data.day)}
        title={greeting(data.userName, now)}
        description={data.practice.tenantName}
        actions={<Button href="/clients" variant="secondary" icon="clients">Clients</Button>}
      />

      <div className="ka-stats">
        <StatCard label="Sessions today" value={sessions.length} icon="calendar" hint={upcoming.length ? `${upcoming.length} still to come` : "None left today"} />
        {noteQueue ? (
          <StatCard label="Notes to finish" value={noteQueue.length} icon="notes" hint={overdueNotes ? `${overdueNotes} past 48 hours` : "All within 48 hours"} deltaTone={overdueNotes ? "negative" : "neutral"} />
        ) : (
          <StatCard label="Unsigned notes" value={backlog?.reduce((sum, row) => sum + row.unsigned, 0) ?? 0} icon="notes" hint="Across the team" />
        )}
        <StatCard label="Consent missing" value={consentGaps.length} icon="shield" hint={consentGaps.length ? "Clients without therapy or data consent" : "Everyone's covered"} />
        <StatCard label="Follow-ups due" value={followUps.length} icon="clock" hint="No session booked in 21+ days" />
      </div>

      <div className="ka-grid-2">
        <Card title="Today's sessions" description={sessions.length ? plural(sessions.length, "session") : undefined} padded={false}>
          {sessions.length === 0 ? (
            <EmptyState icon="calendar" title="Nothing booked today" description="Sessions you schedule will show up here." />
          ) : (
            <ul className="ka-list">
              {sessions.map((s) => (
                <li key={s.sessionId} className="ka-list-row ka-today-session">
                  <span className="ka-today-session__time ka-num">
                    {formatTime(s.startsAt)}
                    <small>{MODE_LABELS[s.mode]}</small>
                  </span>
                  <span className="ka-min0">
                    <Link className="ka-row-link" href={episodeHref(s.clientId, s.episodeId)}>
                      {s.clientName}
                    </Link>
                    <span className="ka-row-sub">
                      {showAllClinicians && s.clinicianName ? `${s.clinicianName} · ` : ""}
                      {s.noteStatus === "signed" ? "Note signed" : s.noteStatus === "draft" ? "Note in draft" : s.status === "completed" ? "No note yet" : `Until ${formatTime(s.endsAt)}`}
                    </span>
                  </span>
                  <Badge tone={SESSION_STATUS[s.status].tone}>{SESSION_STATUS[s.status].label}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {noteQueue ? (
          <Card title="Notes to finish" description="Drafts and past sessions without a note, last 30 days" padded={false}>
            {noteQueue.length === 0 ? (
              <EmptyState icon="check" title="You're all caught up" description="Every recent session has a signed note." />
            ) : (
              <ul className="ka-list">
                {noteQueue.map((n) => (
                  <li key={n.noteId ?? n.sessionId} className="ka-list-row">
                    <Avatar initials={initialsOf(n.clientName)} size="sm" tone={n.overdue ? "danger" : "primary"} />
                    <span className="ka-min0">
                      <Link className="ka-row-link" href={queueHref(n)}>
                        {n.clientName}
                      </Link>
                      <span className="ka-row-sub">
                        {n.sessionAt ? `Session ${formatShortDate(n.sessionAt)}, ${formatTime(n.sessionAt)}` : "Not linked to a session"}
                      </span>
                    </span>
                    <span className="ka-button-row">
                      {n.overdue && <Badge tone="danger" dot>Overdue</Badge>}
                      <Badge tone={n.state === "draft" ? "warning" : "neutral"}>{n.state === "draft" ? "Draft" : "No note"}</Badge>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ) : (
          <Card title="Note backlog by clinician" description="Counts only. Note content stays with each client's care team." padded={false}>
            {!backlog || backlog.length === 0 ? (
              <EmptyState icon="check" title="No backlog" description="Every clinician is up to date with notes." />
            ) : (
              <div className="ka-table-wrap">
                <table className="ka-dtable">
                  <thead>
                    <tr>
                      <th scope="col">Clinician</th>
                      <th scope="col" className="is-num">Drafts</th>
                      <th scope="col" className="is-num">Overdue</th>
                      <th scope="col" className="is-num">No note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {backlog.map((row) => (
                      <tr key={row.clinicianId}>
                        <td>{row.clinicianName ?? "Clinician"}</td>
                        <td className="is-num ka-num">{row.unsigned}</td>
                        <td className="is-num ka-num">{row.overdue ? <Badge tone="danger">{row.overdue}</Badge> : 0}</td>
                        <td className="is-num ka-num">{row.missing}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}
      </div>

      <div className="ka-grid-2">
        <Card title="Consent to collect" description="Active clients without a granted therapy or data-processing consent" padded={false}>
          {consentGaps.length === 0 ? (
            <EmptyState icon="shield" title="No gaps" description="Every active client has the consents they need." />
          ) : (
            <ul className="ka-list">
              {consentGaps.slice(0, 8).map((gap) => (
                <li key={gap.clientId} className="ka-list-row">
                  <Icon name="shield" />
                  <span className="ka-min0">
                    <Link className="ka-row-link" href={`/clients/${gap.clientId}`}>
                      {gap.clientName}
                    </Link>
                    <span className="ka-row-sub">Missing: {gap.missing.map((type) => CONSENT_LABELS[type].toLowerCase()).join(", ")}</span>
                  </span>
                  <Badge tone="warning">Needed</Badge>
                </li>
              ))}
            </ul>
          )}
          {consentGaps.length > 8 && <p className="ka-card__more">And {consentGaps.length - 8} more</p>}
        </Card>

        <Card title="Follow-ups" description="Active clients with no session in 21 days and nothing booked" padded={false}>
          {followUps.length === 0 ? (
            <EmptyState icon="clock" title="No one is overdue for a check-in" />
          ) : (
            <ul className="ka-list">
              {followUps.slice(0, 8).map((f) => (
                <li key={f.clientId} className="ka-list-row">
                  <Avatar initials={initialsOf(f.clientName)} size="sm" tone="neutral" />
                  <span className="ka-min0">
                    <Link className="ka-row-link" href={`/clients/${f.clientId}`}>
                      {f.clientName}
                    </Link>
                    <span className="ka-row-sub">
                      {f.lastSessionAt ? `Last seen ${formatShortDate(f.lastSessionAt)}` : "No sessions yet"}
                      {showAllClinicians && f.clinicianName ? ` · ${f.clinicianName}` : ""}
                    </span>
                  </span>
                  <span />
                </li>
              ))}
            </ul>
          )}
          {followUps.length > 8 && <p className="ka-card__more">And {followUps.length - 8} more</p>}
        </Card>
      </div>

      {overdueInvoices && (
        <Card title="Overdue invoices" description="Unpaid past their due date" padded={false}>
          {overdueInvoices.length === 0 ? (
            <EmptyState icon="rupee" title="Nothing overdue" />
          ) : (
            <div className="ka-table-wrap">
              <table className="ka-dtable">
                <thead>
                  <tr>
                    <th scope="col">Invoice</th>
                    <th scope="col">Client</th>
                    <th scope="col" className="is-num">Outstanding</th>
                    <th scope="col" className="is-num is-hide-sm">Due</th>
                  </tr>
                </thead>
                <tbody>
                  {overdueInvoices.map((invoice) => (
                    <tr key={invoice.invoiceId}>
                      <td className="ka-num">{invoice.number}</td>
                      <td>
                        <Link className="ka-row-link" href={`/clients/${invoice.clientId}`}>
                          {invoice.clientName}
                        </Link>
                      </td>
                      <td className="is-num ka-num">{rupeesFromPaise(invoice.totalPaise - invoice.paidPaise)}</td>
                      <td className="is-num is-hide-sm">
                        {formatShortDate(invoice.dueOn)} <span className="ka-row-sub">{plural(invoice.daysOverdue, "day")} late</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
