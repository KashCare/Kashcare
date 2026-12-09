'use client';

import Link from "next/link";
import { Icon, type IconName } from "./icons";
import { selectRole, useDemoStore } from "../../lib/demo-store";
import type { Role } from "../../lib/demo-data";

export type WorkspaceSection =
  | "home"
  | "schedule"
  | "sessions"
  | "clients"
  | "assessments"
  | "reports"
  | "activities"
  | "finances"
  | "insights";

type NavItem = {
  id: string;
  href: string;
  label: string;
  short?: string;
  icon: IconName;
  section?: WorkspaceSection;
  badge?: string;
};

type NavGroup = { label: string; items: NavItem[] };

const item = {
  home: (label = "Home"): NavItem => ({ id: "home", href: "/dashboard", label, short: "Home", icon: "chart", section: "home" }),
  schedule: (label = "Schedule"): NavItem => ({ id: "schedule", href: "/calendar", label, icon: "calendar", section: "schedule" }),
  sessions: { id: "sessions", href: "/sessions", label: "Sessions & notes", short: "Sessions", icon: "notes", section: "sessions" } as NavItem,
  clients: (label = "Clients"): NavItem => ({ id: "clients", href: "/clients", label, icon: label === "Students" ? "school" : "clients", section: "clients" }),
  followUps: { id: "follow-ups", href: "/dashboard#follow-ups", label: "Follow-ups", icon: "whatsapp" } as NavItem,
  assessments: { id: "assessments", href: "/assessments", label: "Assessments", short: "Assess", icon: "check", section: "assessments", badge: "USP" } as NavItem,
  worksheets: { id: "activities", href: "/activity-library", label: "Worksheets & activities", short: "Worksheets", icon: "spark", section: "activities" } as NavItem,
  reports: { id: "reports", href: "/reports", label: "Reports", icon: "mail", section: "reports" } as NavItem,
  finances: { id: "finances", href: "/finances", label: "Payments", icon: "rupee", section: "finances" } as NavItem,
  insights: { id: "insights", href: "/insights", label: "Practice insights", short: "Insights", icon: "chart", section: "insights" } as NavItem,
};

const navByRole: Record<Role, { groups: NavGroup[]; mobile: NavItem[] }> = {
  individual: {
    groups: [
      { label: "Practice", items: [item.home(), item.schedule(), item.sessions, item.clients(), item.followUps] },
      { label: "Clinical tools", items: [item.assessments, item.worksheets, item.reports] },
      { label: "Business", items: [item.finances, item.insights] },
    ],
    mobile: [item.home(), item.schedule(), item.clients(), item.sessions, item.assessments],
  },
  clinic: {
    groups: [
      { label: "Clinic", items: [item.home("Clinic home"), item.schedule(), item.sessions, item.clients()] },
      { label: "Clinical tools", items: [item.assessments, item.worksheets, item.reports] },
      { label: "Business", items: [item.finances, item.insights] },
    ],
    mobile: [item.home("Clinic home"), item.schedule(), item.clients(), item.assessments, item.finances],
  },
  institution: {
    groups: [
      { label: "Wellbeing", items: [item.home("Wellbeing home"), item.schedule("Calendar"), item.clients("Students")] },
      { label: "Clinical tools", items: [item.assessments, item.worksheets, item.reports] },
      { label: "Insights", items: [item.insights] },
    ],
    mobile: [item.home("Wellbeing home"), item.schedule("Calendar"), item.clients("Students"), item.assessments, item.reports],
  },
};

function NavLink({ entry, active, compact = false }: { entry: NavItem; active: WorkspaceSection; compact?: boolean }) {
  const isActive = entry.section !== undefined && entry.section === active;
  return (
    <Link
      href={entry.href}
      className={isActive ? "is-active" : undefined}
      aria-current={isActive ? "page" : undefined}
      data-tooltip={entry.label}
    >
      <Icon name={entry.icon} />
      <span className="ka-nav__label">
        {compact && entry.short ? entry.short : entry.label}
        {entry.badge && <em className="sr-only"> (key feature)</em>}
      </span>
      {entry.badge && <i className="ka-nav__badge" aria-hidden="true">{entry.badge}</i>}
    </Link>
  );
}

export default function WorkspaceNavigation({ active }: { active: WorkspaceSection }) {
  const role = useDemoStore(selectRole) ?? "individual";
  const { groups, mobile } = navByRole[role];

  return (
    <>
      <aside className="ka-sidebar" aria-label="Workspace">
        <Link className="ka-sidebar__brand" href="/dashboard" aria-label="KashCare home">
          <span className="ka-sidebar__mark" aria-hidden="true">K</span>
          <span className="ka-sidebar__word"><span>Kash</span>Care</span>
        </Link>
        <nav className="ka-nav" aria-label="Primary">
          {groups.map((group) => (
            <div className="ka-nav__group" key={group.label}>
              <p className="ka-nav__heading">{group.label}</p>
              {group.items.map((entry) => <NavLink entry={entry} active={active} key={entry.id} />)}
            </div>
          ))}
        </nav>
        <nav className="ka-nav ka-nav--footer" aria-label="Account">
          <NavLink entry={{ id: "profile", href: "/onboarding", label: "Practice profile", icon: "shield" }} active={active} />
          <NavLink entry={{ id: "help", href: "/#faq", label: "Help center", icon: "alert" }} active={active} />
        </nav>
      </aside>

      <nav className="ka-bottom-nav" aria-label="Primary">
        {mobile.map((entry) => <NavLink entry={entry} active={active} key={entry.id} compact />)}
      </nav>
    </>
  );
}
