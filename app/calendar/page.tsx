"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "../components/home/icons";

const hours = [
  "8am", "9am", "10am", "11am", "12pm", "1pm", "2pm", "3pm", "4pm", "5pm", "6pm",
];

const appointments = [
  { day: 1, hour: 1, name: "Riya K.", type: "Session", state: "Confirmed" },
  { day: 3, hour: 2, name: "Aarav S.", type: "Follow-up", state: "Checked in" },
  { day: 4, hour: 4, name: "Meera N.", type: "Assessment", state: "Upcoming" },
  { day: 5, hour: 3, name: "Kabir M.", type: "Session", state: "Confirmed" },
];

type CalendarView = "Week" | "Day" | "Month";

export default function CalendarPage() {
  const [view, setView] = useState<CalendarView>("Week");
  const [menuOpen, setMenuOpen] = useState(false);
  const [periodOffset, setPeriodOffset] = useState(0);
  const [selectedDayIndex, setSelectedDayIndex] = useState(1);
  const [selectedMonthDate, setSelectedMonthDate] = useState(7);

  const monthDate = new Date(2026, 11 + (view === "Month" ? periodOffset : 0), 1);
  const weekStart = view === "Month"
    ? new Date(monthDate.getFullYear(), monthDate.getMonth(), 1 - monthDate.getDay())
    : new Date(2026, 11, 6 + periodOffset * 7);
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(weekStart);
    date.setDate(date.getDate() + index);
    return {
      date: String(date.getDate()),
      day: new Intl.DateTimeFormat("en", { weekday: "short" }).format(date),
    };
  });
  const selectedDay = new Date(weekStart);
  selectedDay.setDate(selectedDay.getDate() + selectedDayIndex);
  const monthCells = Array.from({ length: 42 }, (_, index) => {
    const date = new Date(weekStart);
    date.setDate(date.getDate() + index);
    return date;
  });
  const periodTitle = view === "Month"
    ? new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }).format(monthDate)
    : view === "Day"
      ? new Intl.DateTimeFormat("en", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(selectedDay)
      : `${new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(weekStart)} – ${new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 6))}`;

  return (
    <main className="ease-calendar">
      <header className="ease-calendar__header">
        <button
          type="button"
          className="ease-calendar__arrow"
          aria-label={view === "Month" ? "Previous month" : "Previous week"}
          onClick={() => setPeriodOffset((offset) => offset - 1)}
        >
          ‹
        </button>
        <div className="ease-calendar__period">
          <strong>{periodTitle}</strong>
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {view} <span aria-hidden="true">⌄</span>
          </button>
          {menuOpen && (
            <div className="ease-calendar__view-menu" role="menu">
              {(["Week", "Day", "Month"] as CalendarView[]).map((option) => (
                <button
                  type="button"
                  role="menuitem"
                  key={option}
                  onClick={() => {
                    setView(option);
                    setPeriodOffset(0);
                    setMenuOpen(false);
                  }}
                >
                  {option}
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          type="button"
          className="ease-calendar__arrow"
          aria-label={view === "Month" ? "Next month" : "Next week"}
          onClick={() => setPeriodOffset((offset) => offset + 1)}
        >
          ›
        </button>
      </header>

      {view === "Week" ? (
        <div className="ease-calendar__week" role="grid" aria-label={`Week of ${periodTitle}`}>
          <div className="ease-calendar__corner" aria-hidden="true" />
          {days.map((day, index) => (
            <button
              type="button"
              className={`ease-calendar__day-heading ${index === selectedDayIndex ? "is-selected" : ""}`}
              key={`${day.day}-${day.date}`}
              onClick={() => {
                setSelectedDayIndex(index);
                setView("Day");
              }}
              aria-label={`Show ${day.day} ${day.date}`}
            >
              <strong>{day.date}</strong>
              <span>{day.day}</span>
            </button>
          ))}

          <div className="ease-calendar__time-list" aria-hidden="true">
            {hours.map((hour) => <span key={hour}>{hour}</span>)}
          </div>

          <div className="ease-calendar__grid">
            {days.map((day) => (
              <div className="ease-calendar__day-column" key={day.date} aria-label={`${day.day} ${day.date}`}>
                {hours.map((hour) => <span className="ease-calendar__hour" key={hour} />)}
                {appointments
                  .filter((appointment) => appointment.day === Number(day.date) - 6)
                  .map((appointment) => (
                    <button
                      type="button"
                      className={`ease-calendar__appointment ease-calendar__appointment--${appointment.state.toLowerCase().replace(" ", "-")}`}
                      style={{ top: `calc(${appointment.hour * 68}px + 8px)` }}
                      key={`${appointment.day}-${appointment.hour}`}
                    >
                      <strong>{appointment.name}</strong>
                      <span>{appointment.type}</span>
                    </button>
                  ))}
              </div>
            ))}
          </div>
        </div>
      ) : view === "Day" ? (
        <div className="ease-calendar__day-view">
          <div className="ease-calendar__day-summary">
            <span>{new Intl.DateTimeFormat("en", { weekday: "long" }).format(selectedDay)}</span>
            <strong>{new Intl.DateTimeFormat("en", { day: "numeric", month: "long", year: "numeric" }).format(selectedDay)}</strong>
            <small>{appointments.filter((appointment) => appointment.day === selectedDayIndex).length} sample sessions</small>
          </div>
          <div className="ease-calendar__day-list">
            {appointments.filter((appointment) => appointment.day === selectedDayIndex).map((appointment) => (
              <button type="button" key={`${appointment.day}-${appointment.hour}`}>
                <time>{8 + appointment.hour}:00</time>
                <p><strong>{appointment.name}</strong><span>{appointment.type}</span></p>
                <em>{appointment.state}</em>
              </button>
            ))}
            {appointments.every((appointment) => appointment.day !== selectedDayIndex) && (
              <p className="ease-calendar__empty">No sample sessions are scheduled for this day.</p>
            )}
          </div>
        </div>
      ) : (
        <div className="ease-calendar__month-view" role="grid" aria-label={periodTitle}>
          {monthCells.map((date) => {
            const inMonth = date.getMonth() === monthDate.getMonth();
            return (
            <button
              type="button"
              key={date.toISOString()}
              className={`${inMonth ? "" : "is-outside-month"} ${date.getDate() === selectedMonthDate && inMonth ? "is-selected" : ""}`}
              aria-pressed={date.getDate() === selectedMonthDate && inMonth}
              onClick={() => {
                if (inMonth) {
                  setSelectedMonthDate(date.getDate());
                  setSelectedDayIndex(date.getDay());
                }
              }}
              disabled={!inMonth}
            >
              <span>{date.getDate()}</span>
              {inMonth && date.getDate() === 7 && <em>Client 01</em>}
              {inMonth && date.getDate() === 10 && <em>Client 02</em>}
              {inMonth && date.getDate() === 12 && <em>2 sessions</em>}
            </button>
            );
          })}
        </div>
      )}

      <nav className="ease-calendar__bottom-nav" aria-label="Application navigation">
        <Link href="/dashboard"><Icon name="chart" /><span>Home</span></Link>
        <Link href="/calendar" className="is-active" aria-current="page"><Icon name="calendar" /><span>Schedule</span></Link>
        <Link href="/assessments"><Icon name="notes" /><span>Assessments</span></Link>
        <Link href="/#faq"><span className="ease-calendar__more">?</span><span>Help</span></Link>
      </nav>
    </main>
  );
}
