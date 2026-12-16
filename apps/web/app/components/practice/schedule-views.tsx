import Link from "next/link";
import { Badge, Card, EmptyState, PageHeader } from "../ui";
import { Icon } from "../home/icons";
import { ScheduleNav } from "./calendar-view";
import NewSessionDialog from "./new-session-dialog";
import {
  AddTimeOffDialog,
  AddWaitlistDialog,
  BookingPageForm,
  ConfirmRequestDialog,
  DeclineRequestDialog,
  RemoveTimeOffButton,
  RemoveWaitlistDialog,
  WaitlistStatusButton,
  WeeklyHoursEditor,
} from "./schedule-controls";
import { formatDate, formatDateTime, formatShortDate } from "@/app/lib/format";
import { addDays, istDateOf } from "@/app/lib/schedule";
import {
  SESSION_MODE_LABELS,
  TIME_OF_DAY_LABELS,
  WEEKDAY_LABELS,
  type AvailabilityPageData,
  type BookingRequest,
  type ClientOption,
  type Clinician,
  type WaitlistEntry,
} from "@/app/lib/practice-types";

const FOR_WHOM = { self: "For themselves", child: "For their child", other: "For someone else" } as const;
const REQUEST_STATUS = {
  pending: { label: "Waiting", tone: "warning" },
  confirmed: { label: "Confirmed", tone: "success" },
  declined: { label: "Declined", tone: "neutral" },
  cancelled: { label: "Withdrawn", tone: "neutral" },
} as const;

export function BookingRequestsView({ pending, recent, clients }: { pending: BookingRequest[]; recent: BookingRequest[]; clients: ClientOption[] }) {
  return (
    <div className="ka-container">
      <PageHeader title="Schedule" description="Requests from your online booking pages. Each one holds its time until you confirm or decline it." />
      <ScheduleNav active="requests" pending={pending.length} />
      <Card title="Waiting for you" description="Confirming books the session and, if needed, registers the client." padded={false}>
        {pending.length === 0 ? (
          <EmptyState icon="calendar" title="No requests waiting" description="When someone asks for a time on your booking page, it shows up here." />
        ) : (
          <ul className="ka-list">
            {pending.map((r) => (
              <li key={r.id} className="ka-list-row ka-request-row">
                <span className="ka-request-row__when">
                  <strong>{formatDateTime(r.startsAt)}</strong>
                  <small>
                    {SESSION_MODE_LABELS[r.mode]} · {r.clinicianName ?? "Clinician"}
                  </small>
                </span>
                <span className="ka-min0">
                  <strong>{r.name}</strong>
                  <span className="ka-row-sub">
                    {FOR_WHOM[r.forWhom]} · <a href={`tel:${r.phone}`}>{r.phone}</a>
                    {r.email && (
                      <>
                        {" · "}
                        <a href={`mailto:${r.email}`}>{r.email}</a>
                      </>
                    )}
                  </span>
                  <span className="ka-row-sub">
                    Ref {r.reference} · asked {formatDateTime(r.createdAt)}
                  </span>
                </span>
                <span className="ka-button-row">
                  <ConfirmRequestDialog request={r} clients={clients} />
                  <DeclineRequestDialog request={r} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {recent.length > 0 && (
        <Card title="Recently handled" padded={false}>
          <ul className="ka-list">
            {recent.map((r) => (
              <li key={r.id} className="ka-list-row ka-request-row">
                <span className="ka-request-row__when">
                  <strong>{formatDateTime(r.startsAt)}</strong>
                  <small>{r.clinicianName ?? "Clinician"}</small>
                </span>
                <span className="ka-min0">
                  {r.name}
                  <span className="ka-row-sub">
                    Ref {r.reference}
                    {r.declineReason ? ` · ${r.declineReason}` : ""}
                  </span>
                </span>
                <Badge tone={r.status === "pending" ? "neutral" : REQUEST_STATUS[r.status].tone}>{r.status === "pending" ? "Expired" : REQUEST_STATUS[r.status].label}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function preference(entry: WaitlistEntry) {
  const days = entry.preferredDays.length === 0 || entry.preferredDays.length === 7 ? "Any day" : entry.preferredDays.map((d) => WEEKDAY_LABELS[d].slice(0, 3)).join(", ");
  return [days, TIME_OF_DAY_LABELS[entry.preferredTimes], entry.mode ? SESSION_MODE_LABELS[entry.mode] : null].filter(Boolean).join(" · ");
}

export function WaitlistView({
  entries,
  clients,
  clinicians,
  bookable,
  today,
}: {
  entries: WaitlistEntry[];
  clients: ClientOption[];
  clinicians: Clinician[];
  bookable: Clinician[];
  today: string;
}) {
  const waitingIds = new Set(entries.map((e) => e.clientId));
  return (
    <div className="ka-container">
      <PageHeader
        title="Schedule"
        description="Clients waiting for a regular slot, oldest first."
        actions={<AddWaitlistDialog clients={clients.filter((c) => !waitingIds.has(c.id))} clinicians={clinicians} />}
      />
      <ScheduleNav active="waitlist" />
      <Card padded={false}>
        {entries.length === 0 ? (
          <EmptyState icon="clients" title="Nobody is waiting" description="Add a client when you can't offer them a regular time yet." />
        ) : (
          <ul className="ka-list">
            {entries.map((e) => {
              const clinician = bookable.find((c) => c.id === e.clinicianId) ? e.clinicianId! : bookable[0]?.id;
              return (
                <li key={e.id} className="ka-list-row ka-waitlist-row">
                  <Icon name="clients" />
                  <span className="ka-min0">
                    <Link className="ka-row-link" href={`/clients/${e.clientId}`}>
                      {e.clientName}
                    </Link>{" "}
                    <span className="ka-muted">· {e.clientCode}</span>
                    <span className="ka-row-sub">
                      {preference(e)} · {e.clinicianName ?? "Any clinician"}
                    </span>
                    {e.note && <span className="ka-row-sub">“{e.note}”</span>}
                    <span className="ka-row-sub">
                      Waiting since {formatShortDate(e.createdAt)}
                      {e.offeredAt ? ` · offered ${formatShortDate(e.offeredAt)}` : ""}
                    </span>
                  </span>
                  <span className="ka-button-row ka-waitlist-row__actions">
                    {e.status === "offered" && <Badge tone="info">Offered</Badge>}
                    {clinician && (
                      <NewSessionDialog
                        label="Book"
                        icon="calendar"
                        variant="secondary"
                        buttonSize="sm"
                        clinicians={bookable}
                        clients={clients.filter((c) => c.id === e.clientId)}
                        defaults={{ date: today, clinicianId: clinician, clientId: e.clientId, waitlistId: e.id, mode: e.mode ?? undefined }}
                      />
                    )}
                    <WaitlistStatusButton entry={e} />
                    <RemoveWaitlistDialog entry={e} />
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}

export function AvailabilityView({ data, today, origin }: { data: AvailabilityPageData; today: string; origin: string }) {
  return (
    <div className="ka-container">
      <PageHeader title="Schedule" description="Working hours, time off and the online booking page. Online booking only offers times inside working hours." />
      <ScheduleNav active="availability" />
      {data.canChooseClinician && data.clinicians.length > 1 && (
        <form className="ka-cal-toolbar__filter ka-availability-picker" action="/calendar/availability" aria-label="Choose clinician">
          <label htmlFor="avail-clinician" className="ka-field__label">
            Clinician
          </label>
          <select id="avail-clinician" name="clinician" defaultValue={data.clinician.id}>
            {data.clinicians.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <button type="submit" className="ka-btn ka-btn--secondary ka-btn--sm">
            Show
          </button>
        </form>
      )}
      <div className="ka-client-layout ka-availability-layout">
        <div className="ka-stack">
          <Card title={`Working hours · ${data.clinician.name}`} description="Weekly, in India time." padded>
            <WeeklyHoursEditor key={data.clinician.id} clinicianId={data.clinician.id} rules={data.rules} />
          </Card>
          <Card title="Time off" action={<AddTimeOffDialog clinicianId={data.clinician.id} today={today} />} padded={false}>
            {data.timeOff.length === 0 ? (
              <EmptyState icon="calendar" title="No time off planned" />
            ) : (
              <ul className="ka-list">
                {data.timeOff.map((t) => {
                  const last = addDays(istDateOf(t.endsAt), -1);
                  const first = istDateOf(t.startsAt);
                  return (
                    <li key={t.id} className="ka-list-row">
                      <Icon name="calendar" />
                      <span className="ka-min0">
                        {first === last ? formatDate(first) : `${formatShortDate(first)} – ${formatDate(last)}`}
                        {t.label && <span className="ka-row-sub">{t.label}</span>}
                      </span>
                      <RemoveTimeOffButton id={t.id} />
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
        <div className="ka-stack">
          <Card title="Online booking page" description="People pick a free time and send a request. You confirm it." padded>
            <BookingPageForm key={data.clinician.id} page={data.page} scope="clinician" practiceSlug={data.practiceSlug} origin={origin} />
          </Card>
          {data.practicePage && (
            <Card title="Practice booking page" description="One link that lists every clinician with booking turned on." padded>
              <BookingPageForm page={data.practicePage} scope="practice" practiceSlug={data.practiceSlug} origin={origin} />
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
