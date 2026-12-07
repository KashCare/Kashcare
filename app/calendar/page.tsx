"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "../components/home/icons";

const days = [
  { date: "6", day: "Sun" },
  { date: "7", day: "Mon" },
  { date: "8", day: "Tue" },
  { date: "9", day: "Wed" },
  { date: "10", day: "Thu" },
  { date: "11", day: "Fri" },
  { date: "12", day: "Sat" },
];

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

  return (
    <main className="ease-calendar">
      <header className="ease-calendar__header">
        <button type="button" className="ease-calendar__arrow" aria-label="Previous week">‹</button>
        <div className="ease-calendar__period">
          <strong>Dec 6 – 12, 2026</strong>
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
                    setMenuOpen(false);
                  }}
                >
                  {option}
                </button>
              ))}
            </div>
          )}
        </div>
        <button type="button" className="ease-calendar__arrow" aria-label="Next week">›</button>
      </header>

      {view === "Week" ? (
        <div className="ease-calendar__week" role="grid" aria-label="Week of 6 December 2026">
          <div className="ease-calendar__corner" aria-hidden="true" />
          {days.map((day, index) => (
            <div className={`ease-calendar__day-heading ${index === 1 ? "is-selected" : ""}`} key={day.date}>
              <strong>{day.date}</strong>
              <span>{day.day}</span>
            </div>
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
            <span>Monday</span>
            <strong>7 December</strong>
            <small>3 sessions · 2 follow-ups</small>
          </div>
          <div className="ease-calendar__day-list">
            {appointments.map((appointment) => (
              <button type="button" key={`${appointment.day}-${appointment.hour}`}>
                <time>{8 + appointment.hour}:00</time>
                <p><strong>{appointment.name}</strong><span>{appointment.type}</span></p>
                <em>{appointment.state}</em>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="ease-calendar__month-view" role="grid" aria-label="December 2026">
          {Array.from({ length: 35 }, (_, index) => index + 1).map((date) => (
            <button type="button" key={date} className={date === 7 ? "is-selected" : ""}>
              <span>{date <= 31 ? date : date - 31}</span>
              {date === 7 && <em>Riya K.</em>}
              {date === 10 && <em>Meera N.</em>}
              {date === 12 && <em>2 sessions</em>}
            </button>
          ))}
        </div>
      )}

      <button type="button" className="ease-calendar__customize">
        <span className="ease-calendar__customize-icon" aria-hidden="true" />
        Customize
      </button>

      <nav className="ease-calendar__bottom-nav" aria-label="Application navigation">
        <Link href="/dashboard"><Icon name="chart" /><span>Home</span></Link>
        <Link href="/calendar" className="is-active"><Icon name="calendar" /><span>Schedule</span></Link>
        <button type="button"><Icon name="notes" /><span>Sessions</span></button>
        <button type="button"><Icon name="whatsapp" /><span>Follow-ups</span></button>
        <button type="button"><span className="ease-calendar__more">•••</span><span>More</span></button>
      </nav>
    </main>
  );
}
