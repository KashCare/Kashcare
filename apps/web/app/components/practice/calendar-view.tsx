import Link from "next/link";
import { Card, EmptyState, PageHeader } from "../ui";
import { Icon } from "../home/icons";
import NewSessionDialog from "./new-session-dialog";
import { SessionBlock } from "./session-dialog";
import { formatDay, formatShortDate, formatTime } from "@/app/lib/format";
import type { CalendarPageData, CalendarSession, CalendarView as View, TimeOff } from "@/app/lib/practice-types";
import { addDays, at, clockLabel, istDateOf, istIso, istMinutes, weekStart } from "@/app/lib/schedule";

/**
 * Day, week and team calendars. The grid is for wide screens; the agenda
 * list below it is what phones (and screen readers) use.
 */

const HOUR_PX = 56;

export function calendarHref(view: View, date: string, clinician = "") {
  const params = new URLSearchParams({ view, date });
  if (clinician && view !== "team") params.set("clinician", clinician);
  return `/calendar?${params}`;
}

export function ScheduleNav({ active, pending }: { active: "calendar" | "requests" | "waitlist" | "availability"; pending?: number }) {
  const items = [
    { id: "calendar", href: "/calendar", label: "Calendar" },
    { id: "requests", href: "/calendar/requests", label: "Booking requests", count: pending },
    { id: "waitlist", href: "/calendar/waitlist", label: "Waitlist" },
    { id: "availability", href: "/calendar/availability", label: "Hours & booking page" },
  ] as const;
  return (
    <nav className="ka-pills ka-schedule-nav" aria-label="Schedule sections">
      {items.map((item) => (
        <Link key={item.id} href={item.href} className="ka-pill" aria-current={active === item.id ? "page" : undefined}>
          {item.label}
          {"count" in item && item.count ? (
            <span className="ka-pill__count" aria-label={`${item.count} waiting`}>
              {item.count}
            </span>
          ) : null}
        </Link>
      ))}
    </nav>
  );
}

type Column = { key: string; label: string; sub?: string; isToday?: boolean; date: string; sessions: CalendarSession[]; timeOff: TimeOff[] };

function rangeLabel(data: CalendarPageData) {
  if (data.view === "week") {
    const first = data.days[0];
    const last = data.days[data.days.length - 1];
    return `${formatShortDate(first)} – ${formatShortDate(last)}`;
  }
  return formatDay(data.date);
}

function columnsFor(data: CalendarPageData): Column[] {
  const inDay = (date: string) => (s: CalendarSession) => istDateOf(s.startsAt) === date;
  const offOn = (date: string) => (t: TimeOff) => at(t.startsAt) < at(istIso(addDays(date, 1), "00:00")) && at(t.endsAt) > at(istIso(date, "00:00"));
  if (data.view === "team") {
    return data.clinicians.map((c) => ({
      key: c.id,
      label: c.name,
      date: data.date,
      sessions: data.sessions.filter((s) => s.clinicianId === c.id),
      timeOff: data.timeOff.filter((t) => t.clinicianId === c.id).filter(offOn(data.date)),
    }));
  }
  // Time off only makes sense in a single-clinician view.
  const singleClinician = Boolean(data.clinicianFilter) || data.clinicians.length === 1;
  return data.days.map((date) => ({
    key: date,
    label: new Intl.DateTimeFormat("en-IN", { weekday: "short", timeZone: "Asia/Kolkata" }).format(new Date(`${date}T12:00:00+05:30`)),
    sub: formatShortDate(date),
    isToday: date === data.today,
    date,
    sessions: data.sessions.filter(inDay(date)),
    timeOff: singleClinician ? data.timeOff.filter(offOn(date)) : [],
  }));
}

/** Side-by-side lanes for overlapping sessions in one column. */
function layout(sessions: CalendarSession[]) {
  const sorted = [...sessions].sort((a, b) => at(a.startsAt) - at(b.startsAt));
  const placed: { s: CalendarSession; lane: number; lanes: number }[] = [];
  let cluster: typeof placed = [];
  let clusterEnd = 0;
  let laneEnds: number[] = [];
  const close = () => {
    const lanes = Math.max(1, ...cluster.map((p) => p.lane + 1));
    cluster.forEach((p) => (p.lanes = lanes));
    cluster = [];
    laneEnds = [];
  };
  for (const s of sorted) {
    if (cluster.length && at(s.startsAt) >= clusterEnd) close();
    let lane = laneEnds.findIndex((end) => end <= at(s.startsAt));
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = at(s.endsAt);
    clusterEnd = cluster.length === 0 ? at(s.endsAt) : Math.max(clusterEnd, at(s.endsAt));
    const item = { s, lane, lanes: 1 };
    cluster.push(item);
    placed.push(item);
  }
  close();
  return placed;
}

function hourRange(columns: Column[]) {
  let first = 8;
  let last = 20;
  for (const c of columns) {
    for (const s of c.sessions) {
      first = Math.min(first, Math.floor(istMinutes(s.startsAt) / 60));
      const end = istDateOf(s.endsAt) === istDateOf(s.startsAt) ? istMinutes(s.endsAt) : 24 * 60;
      last = Math.max(last, Math.ceil(end / 60));
    }
  }
  return { first, last: Math.min(24, last) };
}

function CalendarGrid({ columns, now, showClinician }: { columns: Column[]; now: string; showClinician: boolean }) {
  const { first, last } = hourRange(columns);
  const hours = Array.from({ length: last - first }, (_, i) => first + i);
  const height = (last - first) * HOUR_PX;
  const top = (minutes: number) => ((minutes - first * 60) / 60) * HOUR_PX;

  return (
    <div className="ka-cal-grid" style={{ gridTemplateColumns: `56px repeat(${columns.length}, minmax(120px, 1fr))` }}>
      <div className="ka-cal-grid__corner" />
      {columns.map((c) => (
        <div key={c.key} className={`ka-cal-grid__head${c.isToday ? " is-today" : ""}`}>
          <strong>{c.label}</strong>
          {c.sub && <small>{c.sub}</small>}
        </div>
      ))}
      <div className="ka-cal-grid__hours" style={{ height }}>
        {hours.map((h) => (
          <span key={h} style={{ top: top(h * 60) }}>
            {clockLabel(h * 60)}
          </span>
        ))}
      </div>
      {columns.map((c) => (
        <div key={c.key} className={`ka-cal-grid__col${c.isToday ? " is-today" : ""}`} style={{ height, backgroundSize: `100% ${HOUR_PX}px` }}>
          {c.timeOff.map((t) => {
            const from = at(t.startsAt) <= at(istIso(c.date, "00:00")) ? first * 60 : Math.max(first * 60, istMinutes(t.startsAt));
            const to = at(t.endsAt) >= at(istIso(addDays(c.date, 1), "00:00")) ? last * 60 : Math.min(last * 60, istMinutes(t.endsAt));
            return (
              <div key={t.id} className="ka-cal-off" style={{ top: top(from), height: Math.max(0, top(to) - top(from)) }}>
                {t.label || "Time off"}
              </div>
            );
          })}
          {layout(c.sessions).map(({ s, lane, lanes }) => {
            const start = istMinutes(s.startsAt);
            const end = istDateOf(s.endsAt) === istDateOf(s.startsAt) ? istMinutes(s.endsAt) : 24 * 60;
            return (
              <SessionBlock
                key={s.id}
                session={s}
                now={now}
                compact={end - start < 45}
                showClinician={showClinician}
                style={{
                  top: top(start),
                  height: Math.max(24, top(end) - top(start) - 2),
                  left: `calc(${(lane / lanes) * 100}% + 2px)`,
                  width: `calc(${100 / lanes}% - 4px)`,
                }}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}

function Agenda({ data, columns, now }: { data: CalendarPageData; columns: Column[]; now: string }) {
  const groups =
    data.view === "team"
      ? columns.map((c) => ({ key: c.key, title: c.label, sessions: c.sessions, timeOff: c.timeOff }))
      : columns.map((c) => ({ key: c.key, title: formatDay(c.date), sessions: c.sessions, timeOff: c.timeOff }));
  return (
    <div className="ka-cal-agenda">
      {groups.map((g) => (
        <section key={g.key} className="ka-cal-agenda__day" aria-label={g.title}>
          <h3>{g.title}</h3>
          {g.timeOff.map((t) => (
            <p key={t.id} className="ka-cal-agenda__off">
              <Icon name="calendar" /> {t.label || "Time off"}
            </p>
          ))}
          {g.sessions.length === 0 ? (
            <p className="ka-muted ka-small">No sessions</p>
          ) : (
            <ul className="ka-cal-agenda__list">
              {[...g.sessions]
                .sort((a, b) => at(a.startsAt) - at(b.startsAt))
                .map((s) => (
                  <li key={s.id}>
                    <span className="ka-cal-agenda__time">
                      {formatTime(s.startsAt)}
                      <small>{formatTime(s.endsAt)}</small>
                    </span>
                    <SessionBlock session={s} now={now} showClinician={data.view !== "team" && !data.clinicianFilter && data.clinicians.length > 1} />
                  </li>
                ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

export default function CalendarView({ data, now }: { data: CalendarPageData; now: string }) {
  const columns = columnsFor(data);
  const step = data.view === "week" ? 7 : 1;
  const anchor = data.view === "week" ? weekStart(data.date) : data.date;
  const showClinician = data.view !== "team" && !data.clinicianFilter && data.clinicians.length > 1;
  const live = data.sessions.filter((s) => s.status !== "cancelled").length;

  return (
    <div className="ka-container">
      <PageHeader
        title="Schedule"
        description="Sessions, booking requests, the waitlist and when you're available."
        actions={<NewSessionDialog clinicians={data.bookableClinicians} clients={data.clients} defaults={{ date: data.date < data.today ? data.today : data.date, clinicianId: data.clinicianFilter || undefined }} />}
      />
      <ScheduleNav active="calendar" pending={data.pendingRequests} />

      <div className="ka-cal-toolbar">
        <nav className="ka-segmented-links" aria-label="Calendar view">
          {(["day", "week", "team"] as const).map((v) => (
            <Link key={v} href={calendarHref(v, data.date, data.clinicianFilter)} aria-current={data.view === v ? "page" : undefined}>
              {v === "day" ? "Day" : v === "week" ? "Week" : "Team"}
            </Link>
          ))}
        </nav>
        <div className="ka-cal-toolbar__nav">
          <Link className="ka-icon-btn" href={calendarHref(data.view, addDays(anchor, -step), data.clinicianFilter)} aria-label={data.view === "week" ? "Previous week" : "Previous day"}>
            <Icon name="chevron-left" />
          </Link>
          <Link className="ka-link-btn" href={calendarHref(data.view, data.today, data.clinicianFilter)}>
            Today
          </Link>
          <Link className="ka-icon-btn" href={calendarHref(data.view, addDays(anchor, step), data.clinicianFilter)} aria-label={data.view === "week" ? "Next week" : "Next day"}>
            <Icon name="chevron-right" />
          </Link>
          <h2 className="ka-cal-toolbar__label" aria-live="polite">
            {rangeLabel(data)}
          </h2>
        </div>
        {data.view !== "team" && data.clinicians.length > 1 && (
          <form className="ka-cal-toolbar__filter" action="/calendar" role="search" aria-label="Filter by clinician">
            <input type="hidden" name="view" value={data.view} />
            <input type="hidden" name="date" value={data.date} />
            <label className="ka-sr-only" htmlFor="cal-clinician">
              Clinician
            </label>
            <select id="cal-clinician" name="clinician" defaultValue={data.clinicianFilter}>
              <option value="">All clinicians</option>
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
      </div>

      <Card padded={false} className="ka-cal-card">
        {data.view === "team" && data.clinicians.length === 0 ? (
          <EmptyState icon="team" title="No clinicians yet" description="Invite clinicians from the Team page to see their calendars side by side." />
        ) : (
          <>
            <CalendarGrid columns={columns} now={now} showClinician={showClinician} />
            <Agenda data={data} columns={columns} now={now} />
          </>
        )}
      </Card>
      <p className="ka-footnote">
        <Icon name="calendar" /> {live === 1 ? "1 session" : `${live} sessions`} shown. Times are India time (IST).
      </p>
    </div>
  );
}
