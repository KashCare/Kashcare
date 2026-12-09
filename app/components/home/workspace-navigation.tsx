import Link from "next/link";
import { Icon, type IconName } from "./icons";

type WorkspaceSection = "home" | "schedule" | "assessments" | "activities";

type WorkspaceLink = {
  id: string;
  href: string;
  label: string;
  icon: IconName;
  section?: WorkspaceSection;
};

// Primary destinations, shown in the rail and in the mobile bottom bar.
const primaryLinks: WorkspaceLink[] = [
  { id: "home", href: "/dashboard", label: "Home", icon: "chart", section: "home" },
  { id: "schedule", href: "/calendar", label: "Schedule", icon: "calendar", section: "schedule" },
  { id: "assessments", href: "/assessments", label: "Assessments", icon: "notes", section: "assessments" },
  { id: "activities", href: "/activity-library", label: "Activities", icon: "spark", section: "activities" },
];

// Extra shortcuts, rail only.
const practiceLinks: WorkspaceLink[] = [
  { id: "follow-ups", href: "/dashboard#follow-ups", label: "Follow-ups", icon: "whatsapp" },
  { id: "finances", href: "/dashboard#earnings", label: "Finances", icon: "rupee" },
  { id: "profile", href: "/onboarding", label: "Practice profile", icon: "clients" },
];

function NavLink({ item, active }: { item: WorkspaceLink; active: WorkspaceSection }) {
  const isActive = item.section !== undefined && item.section === active;
  return (
    <Link
      href={item.href}
      className={isActive ? "is-active" : undefined}
      aria-current={isActive ? "page" : undefined}
    >
      <Icon name={item.icon} />
      <span>{item.label}</span>
    </Link>
  );
}

export default function WorkspaceNavigation({ active }: { active: WorkspaceSection }) {
  return (
    <>
      <aside className="ease-workspace-sidebar" aria-label="Workspace navigation">
        <nav aria-label="Primary">
          {primaryLinks.map((item) => <NavLink item={item} active={active} key={item.id} />)}
          <hr aria-hidden="true" />
          {practiceLinks.map((item) => <NavLink item={item} active={active} key={item.id} />)}
        </nav>
        <nav aria-label="Support" className="ease-workspace-sidebar__support">
          <Link href="/#faq">
            <span className="ease-workspace-navigation__help" aria-hidden="true">?</span>
            <span>Help center</span>
          </Link>
        </nav>
      </aside>

      <nav className="ease-workspace-bottom-nav" aria-label="Application navigation">
        {primaryLinks.map((item) => <NavLink item={item} active={active} key={item.id} />)}
        <Link href="/#faq">
          <span className="ease-workspace-navigation__help" aria-hidden="true">?</span>
          <span>Help</span>
        </Link>
      </nav>
    </>
  );
}
