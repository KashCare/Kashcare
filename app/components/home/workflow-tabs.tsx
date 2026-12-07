"use client";

import { useState } from "react";
import { Icon, type IconName } from "./icons";

type Step = {
  key: string;
  label: string;
  icon: IconName;
  title: string;
  text: string;
  points: string[];
  visual: { heading: string; rows: [string, string][]; foot: string };
};

const steps: Step[] = [
  {
    key: "bookings",
    label: "Bookings",
    icon: "calendar",
    title: "Clients book. Your calendar stays tidy.",
    text: "Share one booking link. Clients pick a slot that works, and you stop playing message tag.",
    points: ["Your own booking page", "Working hours and buffers", "Reschedule without the back-and-forth"],
    visual: {
      heading: "This week",
      rows: [
        ["Mon 11:00", "Booked"],
        ["Wed 16:30", "Booked"],
        ["Thu 17:00", "Rescheduled"],
        ["Fri 10:00", "Open"],
      ],
      foot: "4 slots · 1 still open",
    },
  },
  {
    key: "sessions",
    label: "Sessions",
    icon: "notes",
    title: "Everything about a client, in one place.",
    text: "Profiles, session history and notes sit together, so you walk into every session prepared.",
    points: ["Client profiles", "Structured session notes", "Treatment goals alongside history"],
    visual: {
      heading: "Riya K. · Session 6",
      rows: [
        ["Mood check-in", "Improving"],
        ["Goal", "Sleep routine"],
        ["Homework", "Thought log"],
        ["Next session", "Thu 17:00"],
      ],
      foot: "Notes saved to client profile",
    },
  },
  {
    key: "followups",
    label: "Follow-ups",
    icon: "whatsapp",
    title: "Gentle reminders, sent for you.",
    text: "Appointment reminders and follow-ups go out on WhatsApp, so fewer sessions are missed.",
    points: ["Automatic WhatsApp reminders", "Rebooking nudges after a session", "A clear log of what went out"],
    visual: {
      heading: "WhatsApp activity",
      rows: [
        ["Reminder · Aarav", "Delivered"],
        ["Reminder · Kabir", "Read"],
        ["Rebook nudge · Riya", "Rebooked"],
        ["Feedback · Meera", "Sent"],
      ],
      foot: "Sent automatically today",
    },
  },
  {
    key: "billing",
    label: "Billing",
    icon: "rupee",
    title: "Get paid without chasing.",
    text: "Collect payments with UPI links and keep track of who has paid, all next to the session.",
    points: ["UPI payment links", "Invoices and receipts", "See dues at a glance"],
    visual: {
      heading: "Payments",
      rows: [
        ["Riya K. · UPI", "₹1,800"],
        ["Aarav S. · UPI", "₹1,800"],
        ["Kabir M.", "Due"],
        ["This month", "₹38,600"],
      ],
      foot: "Sample figures",
    },
  },
];

export default function WorkflowTabs() {
  const [active, setActive] = useState(0);
  const step = steps[active];

  return (
    <div className="kc-flow">
      <div className="kc-flow__tabs" role="tablist" aria-label="Practice workflow">
        {steps.map((s, i) => (
          <button
            key={s.key}
            type="button"
            role="tab"
            id={`flow-tab-${s.key}`}
            aria-selected={i === active}
            aria-controls="flow-panel"
            className={i === active ? "is-active" : undefined}
            onClick={() => setActive(i)}
          >
            <span className="kc-flow__num">{i + 1}</span>
            {s.label}
          </button>
        ))}
      </div>

      <div
        className="kc-flow__panel"
        role="tabpanel"
        id="flow-panel"
        aria-labelledby={`flow-tab-${step.key}`}
        key={step.key}
      >
        <div className="kc-flow__copy">
          <span className="kc-flow__icon"><Icon name={step.icon} /></span>
          <h3>{step.title}</h3>
          <p>{step.text}</p>
          <ul className="kc-checks">
            {step.points.map((p) => (
              <li key={p}><Icon name="check" />{p}</li>
            ))}
          </ul>
        </div>

        <div className="kc-flow__visual" aria-hidden="true">
          <div className="kc-mini">
            <div className="kc-mini__head">
              <span className="kc-mini__dots"><i /><i /><i /></span>
              {step.visual.heading}
            </div>
            <ul>
              {step.visual.rows.map(([a, b]) => (
                <li key={a}>
                  <span>{a}</span>
                  <em>{b}</em>
                </li>
              ))}
            </ul>
            <div className="kc-mini__foot">{step.visual.foot}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
