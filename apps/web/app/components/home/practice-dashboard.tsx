"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "./icons";

const appointments = [
  { time: "09:30", name: "Riya Kapoor", type: "Initial consultation", state: "Confirmed" },
  { time: "11:00", name: "Aarav Shah", type: "Follow-up session", state: "Checked in" },
  { time: "14:30", name: "Meera Nair", type: "Assessment review", state: "Upcoming" },
];

export default function PracticeDashboard() {
  const router = useRouter();
  const [activeNav, setActiveNav] = useState("Home");
  const [query, setQuery] = useState("");
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showNewMenu, setShowNewMenu] = useState(false);
  const [toast, setToast] = useState("");

  const navItems = [
    { label: "Home", icon: "chart" as const },
    { label: "Calendar", icon: "calendar" as const, href: "/calendar" },
    { label: "Clients", icon: "clients" as const },
    { label: "Assessments", icon: "notes" as const, href: "/assessments" },
    { label: "Reports", icon: "chart" as const },
    { label: "Billing", icon: "rupee" as const },
  ];

  function chooseNav(label: string, href?: string) {
    setActiveNav(label);
    setToast(href ? "" : `${label} view selected`);
    if (href) router.push(href);
  }

  return (
    <div className="kc-dashboard" aria-label="Illustrative KashCare practice dashboard">
      <aside className="kc-dashboard__sidebar">
        <div className="kc-dashboard__brand"><span>K</span><strong>KashCare</strong></div>
        <nav aria-label="Illustrative dashboard navigation">
          {navItems.map((item) => (
            <button
              type="button"
              key={item.label}
              className={activeNav === item.label ? "is-active" : undefined}
              aria-current={activeNav === item.label ? "page" : undefined}
              onClick={() => chooseNav(item.label, item.href)}
            >
              <Icon name={item.icon} />
              {item.label}
            </button>
          ))}
        </nav>
        <div className="kc-dashboard__profile">
          <span>DR</span>
          <p><strong>Dr. R. Sharma</strong><small>Practitioner</small></p>
          <button type="button" aria-label="Open practitioner menu" aria-expanded={showProfileMenu} onClick={() => setShowProfileMenu((open) => !open)}>•••</button>
          {showProfileMenu && (
            <div className="kc-dashboard__profile-menu" role="menu">
              <button type="button" role="menuitem" onClick={() => setToast("Profile settings selected")}>Profile settings</button>
              <button type="button" role="menuitem" onClick={() => router.push("/api/demo-logout")}>Exit demo</button>
            </div>
          )}
        </div>
      </aside>

      <div className="kc-dashboard__main">
        <header className="kc-dashboard__topbar">
          <label className="kc-dashboard__search">
            <Icon name="mail" />
            <input aria-label="Search clients and appointments" placeholder="Search clients, appointments..." value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <div className="kc-dashboard__top-actions">
            <button type="button" className="kc-dashboard__icon-button" aria-label="Notifications" aria-expanded={showNotifications} onClick={() => setShowNotifications((open) => !open)}><Icon name="bell" /></button>
            <button type="button" className="kc-dashboard__new-button" aria-expanded={showNewMenu} onClick={() => setShowNewMenu((open) => !open)}><span>+</span> New</button>
            <span className="kc-dashboard__avatar">DS</span>
            {showNotifications && (
              <div className="kc-dashboard__popover kc-dashboard__notifications" role="dialog" aria-label="Notifications">
                <strong>Notifications</strong>
                <p>Riya Kapoor checked in.</p>
                <p>3 follow-ups are due this week.</p>
              </div>
            )}
            {showNewMenu && (
              <div className="kc-dashboard__popover kc-dashboard__new-menu" role="menu" aria-label="Create new">
                <button type="button" role="menuitem" onClick={() => setToast("New client form selected")}>New client</button>
                <button type="button" role="menuitem" onClick={() => router.push("/calendar")}>New appointment</button>
                <button type="button" role="menuitem" onClick={() => setToast("Assessment selected")}>New assessment</button>
              </div>
            )}
          </div>
        </header>

        <div className="kc-dashboard__body">
          <div className="kc-dashboard__heading">
            <div><small>Thursday, 12 December</small><h2>Good morning, Dr. Sharma</h2></div>
            <span>Demo workspace</span>
          </div>

          <div className="kc-dashboard__metrics">
            <article><span><Icon name="clients" /></span><small>Active clients</small><strong>128</strong><em>+8 this month</em></article>
            <article><span><Icon name="calendar" /></span><small>Today&apos;s sessions</small><strong>6</strong><em>2 remaining</em></article>
            <article><span><Icon name="check" /></span><small>Sessions completed</small><strong>64</strong><em>This month</em></article>
            <article><span><Icon name="bell" /></span><small>Pending follow-ups</small><strong>5</strong><em>Due this week</em></article>
          </div>

          <div className="kc-dashboard__columns">
            <section className="kc-dashboard__appointments">
              <div className="kc-dashboard__section-head"><h3>Upcoming appointments</h3><span>View all</span></div>
              <div className="kc-dashboard__rows">
                {appointments.map((appointment) => (
                  <div className="kc-dashboard__row" key={appointment.time}>
                    <time>{appointment.time}</time>
                    <p><strong>{appointment.name}</strong><small>{appointment.type}</small></p>
                    <span>{appointment.state}</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="kc-dashboard__revenue">
              <div className="kc-dashboard__section-head"><h3>Revenue overview</h3><span>This month</span></div>
              <strong>₹1,12,500</strong>
              <small>Collected revenue · illustrative</small>
              <div className="kc-dashboard__chart" aria-hidden="true">
                {[40, 55, 46, 70, 62, 84, 76, 92].map((height, index) => (
                  <i key={index} style={{ height: `${height}%` }} />
                ))}
              </div>
            </section>
          </div>

          <div className="kc-dashboard__insights">
            <span><Icon name="spark" /></span>
            <p><strong>Recent assessment reports</strong><small>PHQ-9 trend reviewed for 4 clients this week</small></p>
            <em>Clinical review</em>
          </div>

          {toast && (
            <p className="kc-dashboard__toast" role="status" aria-live="polite">
              {toast}
              <button type="button" aria-label="Dismiss message" onClick={() => setToast("")}>×</button>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
