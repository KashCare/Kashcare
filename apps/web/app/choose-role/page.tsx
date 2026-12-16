"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon, type IconName } from "../components/home/icons";
import { demoActions, selectRole, useDemoStore } from "../lib/demo-store";
import type { Role } from "../lib/demo-data";

const roles: { id: Role; title: string; who: string; icon: IconName; points: string[] }[] = [
  {
    id: "individual",
    title: "Individual practitioner",
    who: "Solo counsellors and psychologists",
    icon: "clients",
    points: ["Your schedule, clients and income in one place", "Send, score and track assessments", "Packages, invoices and reminders"],
  },
  {
    id: "clinic",
    title: "Clinic",
    who: "Practices with several therapists",
    icon: "team",
    points: ["Admin, Therapist and Front Desk roles", "Workload, room use and clinic revenue", "Outcomes and no-show rates for each therapist"],
  },
  {
    id: "institution",
    title: "Institution",
    who: "Schools, colleges and universities",
    icon: "school",
    points: ["Class-wide screening with consent tracking", "Anonymised wellbeing dashboard", "Teacher referrals and risk escalation"],
  },
];

export default function ChooseRolePage() {
  const router = useRouter();
  const current = useDemoStore(selectRole);
  const [choice, setChoice] = useState<Role | null>(null);
  const selected = choice ?? current;

  return (
    <main className="kc-app ka-role">
      <div className="ka-role__inner">
        <span className="ease-home__brand"><span>Kash</span><strong>Care</strong></span>
        <h1>How will you use KashCare?</h1>
        <p>We&apos;ll set up your workspace, menu and permissions to match. You can change this later.</p>

        <div className="ka-role__grid" role="radiogroup" aria-label="Account type">
          {roles.map((role) => (
            <button
              type="button"
              role="radio"
              aria-checked={selected === role.id}
              className={`ka-role__card${selected === role.id ? " is-selected" : ""}`}
              key={role.id}
              onClick={() => setChoice(role.id)}
            >
              <span className="ka-role__icon"><Icon name={role.icon} /></span>
              <strong>{role.title}</strong>
              <small>{role.who}</small>
              <ul>
                {role.points.map((point) => <li key={point}>{point}</li>)}
              </ul>
            </button>
          ))}
        </div>

        <button
          type="button"
          className="ka-button ka-button--primary ka-button--wide"
          disabled={!selected}
          onClick={() => {
            if (!selected) return;
            demoActions.setRole(selected);
            router.push("/dashboard");
          }}
        >
          Continue
        </button>
      </div>
    </main>
  );
}
