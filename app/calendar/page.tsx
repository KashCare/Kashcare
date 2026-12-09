"use client";

import { useMemo, useState, type FormEvent } from "react";
import WorkspaceShell from "../components/workspace/workspace-shell";
import { Icon } from "../components/home/icons";
import { Badge, Button, Card, Dialog, Field, PageHeader, Segmented, TabPanel, Tabs, toast } from "../components/ui";
import { DEMO_TODAY, clientById, formatTime, rupees, sampleClients, workingHours, type Session } from "../lib/demo-data";
import { demoActions } from "../lib/demo-store";
import {
  addDays,
  fmt,
  fromIso,
  minutesOf,
  sessionStatusLabel,
  sessionStatusTone,
  useSessions,
  useTimeOff,
  weekStartOf,
} from "../lib/practice";

type CalendarView = "Day" | "Week" | "Month";
type ScheduleTab = "calendar" | "hours";

const FIRST_HOUR = 8;
const LAST_HOUR = 20;
const ROW = 56; // px per hour
const hours = Array.from({ length: LAST_HOUR - FIRST_HOUR }, (_, index) => FIRST_HOUR + index);
const weekdayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

type Draft = { clientId: string; date: string; start: string; type: Session["type"]; mode: Session["mode"]; fee: number };
const emptyDraft = (date = DEMO_TODAY, start = "10:00"): Draft => ({ clientId: sampleClients[0].id, date, start, type: "Session", mode: "Online", fee: 1800 });

export default function SchedulePage() {
  const sessions = useSessions();
  const timeOff = useTimeOff();
  const [tab, setTab] = useState<ScheduleTab>("calendar");
  const [view, setView] = useState<CalendarView>("Week");
  const [anchor, setAnchor] = useState(DEMO_TODAY);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [openSession, setOpenSession] = useState<Session | null>(null);
  const [timeOffOpen, setTimeOffOpen] = useState(false);
  const [timeOffDate, setTimeOffDate] = useState(addDays(DEMO_TODAY, 3));

  const weekStart = weekStartOf(anchor);
  const visibleDays = view === "Day" ? [anchor] : Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));

  const sessionsByDay = useMemo(() => {
    const map = new Map<string, Session[]>();
    for (const session of sessions) {
      if (session.status === "cancelled") continue;
      map.set(session.date, [...(map.get(session.date) ?? []), session]);
    }
    return map;
  }, [sessions]);

  const bookableHours = (date: string) => {
    if (date < DEMO_TODAY || timeOff.includes(date)) return [];
    const ranges = workingHours[fromIso(date).getDay()] ?? [];
    const taken = (sessionsByDay.get(date) ?? []).map((session) => Math.floor(minutesOf(session.start) / 60));
    return ranges.flatMap(([start, end]) => Array.from({ length: end - start }, (_, index) => start + index)).filter((hour) => !taken.includes(hour));
  };

  const todaySessions = sessionsByDay.get(DEMO_TODAY) ?? [];
  const openThisWeek = Array.from({ length: 7 }, (_, index) => addDays(weekStartOf(DEMO_TODAY), index)).reduce((sum, date) => sum + bookableHours(date).length, 0);

  const step = (direction: 1 | -1) => {
    if (view === "Day") setAnchor(addDays(anchor, direction));
    else if (view === "Week") setAnchor(addDays(anchor, direction * 7));
    else {
      const date = fromIso(anchor);
      date.setMonth(date.getMonth() + direction, 1);
      setAnchor(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-01`);
    }
  };

  const unit = view === "Day" ? "day" : view === "Week" ? "week" : "month";
  const title =
    view === "Month"
      ? fmt(anchor, { month: "long", year: "numeric" })
      : view === "Day"
        ? fmt(anchor, { weekday: "long", day: "numeric", month: "long" })
        : `${fmt(weekStart, { day: "numeric", month: "short" })} – ${fmt(addDays(weekStart, 6), { day: "numeric", month: "short", year: "numeric" })}`;

  const conflict = draft ? sessions.some((session) => session.status !== "cancelled" && session.date === draft.date && session.start.slice(0, 2) === draft.start.slice(0, 2)) : false;
  const draftOnTimeOff = draft ? timeOff.includes(draft.date) : false;

  const submitBooking = (event: FormEvent) => {
    event.preventDefault();
    if (!draft || conflict || draftOnTimeOff) return;
    setSaving(true);
    window.setTimeout(() => {
      demoActions.addBooking({ ...draft, minutes: 50, status: "scheduled" });
      setSaving(false);
      setDraft(null);
      setAnchor(draft.date);
      toast(`Session booked with ${clientById(draft.clientId)?.name} on ${fmt(draft.date, { day: "numeric", month: "short" })}`);
    }, 450);
  };

  const updateStatus = (session: Session, status: Session["status"]) => {
    demoActions.setSessionStatus(session.id, status);
    setOpenSession(null);
    toast(`${clientById(session.clientId)?.name}: marked ${sessionStatusLabel[status].toLowerCase()}`);
  };

  return (
    <WorkspaceShell active="schedule">
      <div className="ka-container">
        <PageHeader
          title="Schedule"
          description={
            <>
              <strong>Today, {fmt(DEMO_TODAY, { weekday: "short", day: "numeric", month: "short" })}</strong> · {todaySessions.length} session{todaySessions.length === 1 ? "" : "s"} · {openThisWeek} bookable hours open this week
            </>
          }
          actions={
            <>
              <Button icon="clock" onClick={() => setTimeOffOpen(true)}>Time off</Button>
              <Button icon="calendar" onClick={() => setTab("hours")}>Add bookable time</Button>
              <Button variant="primary" icon="plus" onClick={() => setDraft(emptyDraft(anchor >= DEMO_TODAY ? anchor : DEMO_TODAY))}>New booking</Button>
            </>
          }
        />

        <Tabs
          idPrefix="schedule"
          label="Schedule sections"
          value={tab}
          onChange={setTab}
          items={[
            { id: "calendar", label: "Calendar", icon: "calendar" },
            { id: "hours", label: "Working hours", icon: "clock" },
          ]}
        />

        <TabPanel idPrefix="schedule" active={tab}>
          {tab === "calendar" ? (
            <Card className="ka-cal">
              <div className="ka-cal__toolbar">
                <div className="ka-cal__nav">
                  <button type="button" className="ka-icon-btn ka-icon-btn--sm" aria-label={`Previous ${unit}`} onClick={() => step(-1)}>
                    <Icon name="chevron-left" />
                  </button>
                  <button type="button" className="ka-icon-btn ka-icon-btn--sm" aria-label={`Next ${unit}`} onClick={() => step(1)}>
                    <Icon name="chevron-right" />
                  </button>
                  <Button size="sm" onClick={() => setAnchor(DEMO_TODAY)} disabled={view === "Day" ? anchor === DEMO_TODAY : weekStartOf(anchor) === weekStartOf(DEMO_TODAY) && view === "Week"}>
                    Today
                  </Button>
                  <h2 className="ka-cal__title" aria-live="polite">{title}</h2>
                </div>
                <div className="ka-cal__legend" aria-hidden="true">
                  <span><i className="is-booked" /> Booked</span>
                  <span><i className="is-open" /> Bookable</span>
                  <span><i className="is-off" /> Time off</span>
                </div>
                <Segmented label="Calendar view" options={["Day", "Week", "Month"] as CalendarView[]} value={view} onChange={setView} />
              </div>

              {view === "Month" ? (
                <MonthGrid
                  anchor={anchor}
                  sessionsByDay={sessionsByDay}
                  timeOff={timeOff}
                  onPickDay={(date) => {
                    setAnchor(date);
                    setView("Day");
                  }}
                />
              ) : (
                <div className={`ka-cal__scroll${view === "Day" ? " is-day" : ""}`}>
                  <div className="ka-cal__grid" style={{ gridTemplateColumns: `56px repeat(${visibleDays.length}, minmax(${view === "Day" ? 240 : 104}px, 1fr))` }}>
                    <div className="ka-cal__corner" aria-hidden="true" />
                    {visibleDays.map((date) => {
                      const isToday = date === DEMO_TODAY;
                      const count = sessionsByDay.get(date)?.length ?? 0;
                      return (
                        <button
                          type="button"
                          key={date}
                          className={`ka-cal__dayhead${isToday ? " is-today" : ""}${date === anchor && view === "Week" ? " is-selected" : ""}`}
                          onClick={() => {
                            setAnchor(date);
                            setView("Day");
                          }}
                          aria-label={`${fmt(date, { weekday: "long", day: "numeric", month: "long" })}, ${count} session${count === 1 ? "" : "s"}. Open day view`}
                          aria-current={isToday ? "date" : undefined}
                        >
                          <span>{fmt(date, { weekday: "short" })}</span>
                          <strong>{fmt(date, { day: "numeric" })}</strong>
                        </button>
                      );
                    })}

                    <div className="ka-cal__times" aria-hidden="true">
                      {hours.map((hour) => (
                        <span key={hour} style={{ height: ROW }}>{formatTime(`${hour}:00`)}</span>
                      ))}
                    </div>

                    {visibleDays.map((date) => {
                      const off = timeOff.includes(date);
                      const daySessions = sessionsByDay.get(date) ?? [];
                      return (
                        <div
                          key={date}
                          className={`ka-cal__col${date === DEMO_TODAY ? " is-today" : ""}${off ? " is-off" : ""}${date < DEMO_TODAY ? " is-past" : ""}`}
                          style={{ height: hours.length * ROW }}
                          role="group"
                          aria-label={fmt(date, { weekday: "long", day: "numeric", month: "long" })}
                        >
                          {off && <span className="ka-cal__off-label">Time off</span>}
                          {bookableHours(date).map((hour) => (
                            <button
                              type="button"
                              key={hour}
                              className="ka-cal__slot"
                              style={{ top: (hour - FIRST_HOUR) * ROW + 3, height: ROW - 6 }}
                              onClick={() => setDraft(emptyDraft(date, `${String(hour).padStart(2, "0")}:00`))}
                              aria-label={`Book ${formatTime(`${hour}:00`)} on ${fmt(date, { weekday: "long", day: "numeric", month: "short" })}`}
                            >
                              <Icon name="plus" />
                              <span>Bookable</span>
                            </button>
                          ))}
                          {daySessions.map((session) => {
                            const client = clientById(session.clientId);
                            const top = ((minutesOf(session.start) - FIRST_HOUR * 60) / 60) * ROW + 2;
                            return (
                              <button
                                type="button"
                                key={session.id}
                                className={`ka-cal__event is-${session.status}`}
                                style={{ top, height: (session.minutes / 60) * ROW - 4 }}
                                onClick={() => setOpenSession(session)}
                                aria-label={`${client?.name}, ${session.type}, ${formatTime(session.start)}, ${session.mode}, ${sessionStatusLabel[session.status]}`}
                              >
                                <strong>{client?.name}</strong>
                                <span>
                                  <Icon name={session.mode === "Online" ? "video" : "pin"} />
                                  {formatTime(session.start)} · {session.type}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </Card>
          ) : (
            <WorkingHours />
          )}
        </TabPanel>
      </div>

      {/* New booking */}
      <Dialog
        open={draft !== null}
        onClose={() => !saving && setDraft(null)}
        title="New booking"
        description="Clients get a confirmation by WhatsApp and email (demo: nothing is sent)."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDraft(null)} disabled={saving}>Cancel</Button>
            <Button variant="primary" type="submit" form="booking-form" loading={saving} disabled={conflict || draftOnTimeOff}>
              {saving ? "Booking…" : "Book session"}
            </Button>
          </>
        }
      >
        {draft && (
          <form id="booking-form" className="ka-form-grid" onSubmit={submitBooking}>
            <div className="is-wide">
              <Field label="Client">
                <select value={draft.clientId} onChange={(event) => setDraft({ ...draft, clientId: event.target.value })}>
                  {sampleClients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
                </select>
              </Field>
            </div>
            <Field label="Date">
              <input type="date" value={draft.date} min={DEMO_TODAY} required onChange={(event) => setDraft({ ...draft, date: event.target.value })} />
            </Field>
            <Field label="Start time" hint="50-minute session">
              <select value={draft.start} onChange={(event) => setDraft({ ...draft, start: event.target.value })}>
                {hours.map((hour) => {
                  const value = `${String(hour).padStart(2, "0")}:00`;
                  return <option key={value} value={value}>{formatTime(value)}</option>;
                })}
              </select>
            </Field>
            <Field label="Session type">
              <select value={draft.type} onChange={(event) => setDraft({ ...draft, type: event.target.value as Session["type"] })}>
                {(["Intake", "Session", "Follow-up", "Review"] as const).map((type) => <option key={type}>{type}</option>)}
              </select>
            </Field>
            <Field label="Mode">
              <select value={draft.mode} onChange={(event) => setDraft({ ...draft, mode: event.target.value as Session["mode"] })}>
                <option>Online</option>
                <option>In person</option>
              </select>
            </Field>
            <Field label="Fee (₹)">
              <input type="number" min={0} step={100} value={draft.fee} onChange={(event) => setDraft({ ...draft, fee: Number(event.target.value) })} />
            </Field>
            {(conflict || draftOnTimeOff) && (
              <p className="ka-inline-error is-wide" role="alert">
                <Icon name="alert" /> {draftOnTimeOff ? "This day is marked as time off." : "You already have a session at this time. Pick another slot."}
              </p>
            )}
          </form>
        )}
      </Dialog>

      {/* Session details */}
      <Dialog
        open={openSession !== null}
        onClose={() => setOpenSession(null)}
        title={openSession ? clientById(openSession.clientId)?.name : ""}
        description={openSession ? `${fmt(openSession.date, { weekday: "long", day: "numeric", month: "long" })} · ${formatTime(openSession.start)} · ${openSession.minutes} min` : undefined}
        footer={
          openSession && (
            <>
              <Button href={`/clients?client=${openSession.clientId}`} variant="ghost">Client profile</Button>
              <Button href={`/sessions?session=${openSession.id}`} variant="primary" icon="notes">
                {openSession.status === "completed" ? "Open notes" : "Prepare notes"}
              </Button>
            </>
          )
        }
      >
        {openSession && (
          <div className="ka-stack">
            <dl className="ka-facts ka-facts--inline">
              <div><dt>Type</dt><dd>{openSession.type}</dd></div>
              <div><dt>Mode</dt><dd>{openSession.mode}</dd></div>
              <div><dt>Fee</dt><dd>{rupees(openSession.fee)}</dd></div>
              <div><dt>Status</dt><dd><Badge tone={sessionStatusTone[openSession.status]} dot>{sessionStatusLabel[openSession.status]}</Badge></dd></div>
            </dl>
            {openSession.status === "scheduled" && (
              <div className="ka-button-row" role="group" aria-label="Update status">
                <Button size="sm" icon="check" onClick={() => updateStatus(openSession, "completed")}>Mark completed</Button>
                <Button size="sm" onClick={() => updateStatus(openSession, "no-show")}>No-show</Button>
                <Button size="sm" variant="danger" onClick={() => updateStatus(openSession, "cancelled")}>Cancel session</Button>
              </div>
            )}
          </div>
        )}
      </Dialog>

      {/* Time off */}
      <Dialog
        open={timeOffOpen}
        onClose={() => setTimeOffOpen(false)}
        title="Time off"
        description="Blocked days hide bookable slots so clients can't book them."
        footer={<Button onClick={() => setTimeOffOpen(false)}>Done</Button>}
      >
        <form
          className="ka-inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!timeOff.includes(timeOffDate)) {
              demoActions.toggleTimeOff(timeOffDate);
              toast(`${fmt(timeOffDate, { day: "numeric", month: "short" })} blocked as time off`);
            }
          }}
        >
          <Field label="Day">
            <input type="date" min={DEMO_TODAY} value={timeOffDate} onChange={(event) => setTimeOffDate(event.target.value)} />
          </Field>
          <Button type="submit" variant="primary" disabled={timeOff.includes(timeOffDate)}>
            {timeOff.includes(timeOffDate) ? "Already blocked" : "Block day"}
          </Button>
        </form>
        {(sessionsByDay.get(timeOffDate)?.length ?? 0) > 0 && !timeOff.includes(timeOffDate) && (
          <p className="ka-inline-error" role="note"><Icon name="alert" /> You have sessions that day. Reschedule them after blocking it.</p>
        )}
        {timeOff.length === 0 ? (
          <p className="ka-muted ka-small">No time off planned.</p>
        ) : (
          <ul className="ka-chip-list" aria-label="Planned time off">
            {timeOff.slice().sort().map((date) => (
              <li key={date}>
                {fmt(date, { weekday: "short", day: "numeric", month: "short" })}
                <button type="button" aria-label={`Remove time off on ${fmt(date, { day: "numeric", month: "long" })}`} onClick={() => demoActions.toggleTimeOff(date)}>
                  <Icon name="close" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Dialog>
    </WorkspaceShell>
  );
}

function MonthGrid({
  anchor,
  sessionsByDay,
  timeOff,
  onPickDay,
}: {
  anchor: string;
  sessionsByDay: Map<string, Session[]>;
  timeOff: string[];
  onPickDay: (date: string) => void;
}) {
  const first = `${anchor.slice(0, 7)}-01`;
  const start = weekStartOf(first);
  const cells = Array.from({ length: 42 }, (_, index) => addDays(start, index));
  return (
    <div className="ka-month">
      <div className="ka-month__weekdays" aria-hidden="true">
        {weekdayNames.map((day) => <span key={day}>{day.slice(0, 3)}</span>)}
      </div>
      <div className="ka-month__grid">
        {cells.map((date) => {
          const inMonth = date.slice(0, 7) === anchor.slice(0, 7);
          const daySessions = sessionsByDay.get(date) ?? [];
          return (
            <button
              type="button"
              key={date}
              className={`ka-month__cell${inMonth ? "" : " is-outside"}${date === DEMO_TODAY ? " is-today" : ""}${timeOff.includes(date) ? " is-off" : ""}`}
              onClick={() => onPickDay(date)}
              aria-label={`${fmt(date, { weekday: "long", day: "numeric", month: "long" })}: ${daySessions.length} session${daySessions.length === 1 ? "" : "s"}${timeOff.includes(date) ? ", time off" : ""}`}
            >
              <span className="ka-month__date">{fmt(date, { day: "numeric" })}</span>
              {daySessions.slice(0, 2).map((session) => (
                <em key={session.id} className={`is-${session.status}`}>
                  {formatTime(session.start)} {clientById(session.clientId)?.name}
                </em>
              ))}
              {daySessions.length > 2 && <small>+{daySessions.length - 2} more</small>}
              {timeOff.includes(date) && <small>Time off</small>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function WorkingHours() {
  const [days, setDays] = useState(() =>
    weekdayNames.map((name, index) => {
      const jsDay = (index + 1) % 7;
      const ranges = workingHours[jsDay] ?? [];
      return {
        name,
        on: ranges.length > 0,
        ranges: ranges.length ? ranges.map(([start, end]) => ({ start: `${String(start).padStart(2, "0")}:00`, end: `${String(end).padStart(2, "0")}:00` })) : [{ start: "10:00", end: "13:00" }],
      };
    }),
  );
  const [length, setLength] = useState("50");
  const [buffer, setBuffer] = useState("10");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  const update = (updater: (current: typeof days) => typeof days) => {
    setDays(updater);
    setDirty(true);
  };

  const totalHours = days
    .filter((day) => day.on)
    .flatMap((day) => day.ranges)
    .reduce((sum, range) => sum + Math.max(0, (minutesOf(range.end) - minutesOf(range.start)) / 60), 0);

  return (
    <div className="ka-split ka-split--wide">
      <Card title="Weekly availability" description="Clients can book any open hour inside these ranges.">
        <ul className="ka-hours">
          {days.map((day, dayIndex) => (
            <li key={day.name} className={day.on ? undefined : "is-off"}>
              <label className="ka-switch">
                <input
                  type="checkbox"
                  checked={day.on}
                  onChange={(event) => update((current) => current.map((item, index) => (index === dayIndex ? { ...item, on: event.target.checked } : item)))}
                />
                <span aria-hidden="true" />
                <strong>{day.name}</strong>
              </label>
              {day.on ? (
                <div className="ka-hours__ranges">
                  {day.ranges.map((range, rangeIndex) => (
                    <div className="ka-hours__range" key={rangeIndex}>
                      <input
                        type="time"
                        aria-label={`${day.name} range ${rangeIndex + 1} start`}
                        value={range.start}
                        onChange={(event) => update((current) => current.map((item, index) => (index === dayIndex ? { ...item, ranges: item.ranges.map((r, i) => (i === rangeIndex ? { ...r, start: event.target.value } : r)) } : item)))}
                      />
                      <span aria-hidden="true">–</span>
                      <input
                        type="time"
                        aria-label={`${day.name} range ${rangeIndex + 1} end`}
                        value={range.end}
                        onChange={(event) => update((current) => current.map((item, index) => (index === dayIndex ? { ...item, ranges: item.ranges.map((r, i) => (i === rangeIndex ? { ...r, end: event.target.value } : r)) } : item)))}
                      />
                      {day.ranges.length > 1 && (
                        <button
                          type="button"
                          className="ka-icon-btn ka-icon-btn--sm"
                          aria-label={`Remove ${day.name} range ${rangeIndex + 1}`}
                          onClick={() => update((current) => current.map((item, index) => (index === dayIndex ? { ...item, ranges: item.ranges.filter((_, i) => i !== rangeIndex) } : item)))}
                        >
                          <Icon name="close" />
                        </button>
                      )}
                    </div>
                  ))}
                  {day.ranges.length < 3 && (
                    <button
                      type="button"
                      className="ka-link-btn"
                      onClick={() => update((current) => current.map((item, index) => (index === dayIndex ? { ...item, ranges: [...item.ranges, { start: "16:00", end: "19:00" }] } : item)))}
                    >
                      <Icon name="plus" /> Add hours
                    </button>
                  )}
                </div>
              ) : (
                <span className="ka-muted ka-small">Unavailable</span>
              )}
            </li>
          ))}
        </ul>
      </Card>
      <div className="ka-stack">
        <Card title="Session settings" padded>
          <Field label="Session length">
            <select value={length} onChange={(event) => { setLength(event.target.value); setDirty(true); }}>
              <option value="45">45 minutes</option>
              <option value="50">50 minutes</option>
              <option value="60">60 minutes</option>
            </select>
          </Field>
          <Field label="Break between sessions">
            <select value={buffer} onChange={(event) => { setBuffer(event.target.value); setDirty(true); }}>
              <option value="0">No break</option>
              <option value="10">10 minutes</option>
              <option value="15">15 minutes</option>
            </select>
          </Field>
          <p className="ka-muted ka-small">{totalHours} bookable hours a week.</p>
          <Button
            variant="primary"
            block
            loading={saving}
            disabled={!dirty}
            onClick={() => {
              setSaving(true);
              window.setTimeout(() => {
                setSaving(false);
                setDirty(false);
                toast("Working hours saved");
              }, 500);
            }}
          >
            {saving ? "Saving…" : dirty ? "Save changes" : "Saved"}
          </Button>
        </Card>
        <Card title="Google Calendar" padded>
          <p className="ka-muted ka-small">Sync busy times so clients never book over personal events.</p>
          <Button icon="calendar" block disabled>Connect (coming soon)</Button>
        </Card>
      </div>
    </div>
  );
}
