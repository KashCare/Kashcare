'use client';

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "../home/icons";
import { Toaster } from "../ui";
import WorkspaceNavigation, { type WorkspaceSection } from "../home/workspace-navigation";
import { demoActions, selectPlan, selectRole, useDemoStore } from "../../lib/demo-store";
import type { Role } from "../../lib/demo-data";

export const roleProfiles: Record<Role, { initials: string; name: string; org: string; practice: string; label: string }> = {
  individual: { initials: "RS", name: "Dr. R. Sharma", org: "Solo practice · Psychological wellness & therapy", practice: "Dr. R. Sharma · Psychological Wellness & Therapy", label: "Individual practitioner" },
  clinic: { initials: "CA", name: "Clinic Admin", org: "Demo Wellness Clinic · 3 therapists", practice: "Demo Wellness Clinic", label: "Clinic" },
  institution: { initials: "SC", name: "School Counsellor", org: "Demo Public School · Counselling cell", practice: "Demo Public School · Counselling Cell", label: "Institution" },
};

export default function WorkspaceShell({
  active,
  children,
  notifications,
  account,
}: {
  active: WorkspaceSection;
  children: ReactNode;
  notifications?: string[];
  /**
   * The signed-in user and practice, for pages backed by the practice
   * database. When given, the demo-only controls (workspace picker, plan
   * switch, sample notifications) are hidden.
   */
  account?: ReactNode;
}) {
  const role = useDemoStore(selectRole) ?? "individual";
  const plan = useDemoStore(selectPlan);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const bellRef = useRef<HTMLButtonElement>(null);
  const profile = roleProfiles[role];
  const items = notifications ?? ["A new assessment response is ready to review."];

  // Close the notifications panel with Escape and return focus to the bell.
  useEffect(() => {
    if (!notificationsOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setNotificationsOpen(false);
        bellRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [notificationsOpen]);

  return (
    <div className="ease-home kc-app ka-shell">
      <a className="ka-skip" href="#main-content">Skip to content</a>
      <WorkspaceNavigation active={active} />
      <header className="ka-topbar">
        <Link className="ka-topbar__brand" href="/dashboard" aria-label="KashCare home">
          <span>Kash</span>Care
        </Link>
        {account === undefined && (
        <div className="ka-topbar__context">
          <label className="ka-topbar__role">
            <span>Workspace</span>
            <select value={role} onChange={(event) => demoActions.setRole(event.target.value as Role)}>
              <option value="individual">Individual practitioner</option>
              <option value="clinic">Clinic admin</option>
              <option value="institution">Institution counsellor</option>
            </select>
          </label>
          <button
            type="button"
            className={`ka-plan${plan === "pro" ? " is-pro" : ""}`}
            onClick={() => demoActions.setPlan(plan === "pro" ? "free" : "pro")}
            aria-label={`${plan === "pro" ? "Pro" : "Free"} plan. Demo only: switch plan`}
          >
            {plan === "pro" ? "Pro" : "Free"} plan
          </button>
        </div>
        )}
        <div className="ka-topbar__actions">
          <Link className="ka-topbar__help" href="/#faq">
            <Icon name="alert" /> <span>Help</span>
          </Link>
          {account === undefined && (
          <div className="ka-topbar__bell-wrap">
            <button
              ref={bellRef}
              type="button"
              className="ka-icon-btn"
              aria-label={`Notifications, ${items.length} new`}
              aria-expanded={notificationsOpen}
              aria-controls="ka-notifications"
              onClick={() => setNotificationsOpen((open) => !open)}
            >
              <Icon name="bell" />
              <span className="ka-icon-btn__dot" aria-hidden="true">{items.length}</span>
            </button>
            {notificationsOpen && (
              <div className="ka-popover" id="ka-notifications" role="dialog" aria-label="Notifications">
                <strong>Notifications</strong>
                <ul>
                  {items.map((item) => <li key={item}>{item}</li>)}
                </ul>
                <p>Workspace data shown here is illustrative.</p>
              </div>
            )}
          </div>
          )}
          {account !== undefined ? account : (
          <Link className="ka-topbar__profile" href="/choose-role" aria-label={`${profile.name}. Change account type`}>
            <span className="ka-avatar2 ka-avatar2--primary ka-avatar2--md" aria-hidden="true">{profile.initials}</span>
            <span className="ka-topbar__who">
              <strong>{profile.name}</strong>
              <small>{profile.org}</small>
            </span>
          </Link>
          )}
        </div>
      </header>
      <main id="main-content" className="ka-main" tabIndex={-1}>
        {children}
      </main>
      <Toaster />
    </div>
  );
}
