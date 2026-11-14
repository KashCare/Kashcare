
"use client";

import { useState } from "react";

const navigation = [
  { label: "Dashboard", icon: "⌂" },
  { label: "Clients", icon: "♙" },
  { label: "Appointments", icon: "▦" },
  { label: "Clinical Records", icon: "▤" },
  { label: "Assessments", icon: "◎" },
  { label: "Treatment Plans", icon: "♡" },
  { label: "Billing", icon: "₹" },
  { label: "Reports", icon: "▥" },
];

const appointments = [
  { time: "09:30 AM", name: "Sample Client A", type: "Individual therapy", status: "Confirmed" },
  { time: "11:00 AM", name: "Sample Client B", type: "Initial consultation", status: "Confirmed" },
  { time: "01:30 PM", name: "Sample Client C", type: "Follow-up session", status: "Pending" },
  { time: "03:00 PM", name: "Sample Client D", type: "Online consultation", status: "Confirmed" },
];

export default function Home() {
  const [active, setActive] = useState("Dashboard");
  const [notice, setNotice] = useState("");

  return (
    <main className="workspace">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">K</div>
          <div>
            <strong>KashCare</strong>
            <span>Practice Management</span>
          </div>
        </div>

        <div className="workspace-label">WORKSPACE</div>

        <nav className="navigation">
          {navigation.map((item) => (
            <button
              key={item.label}
              className={`nav-item ${active === item.label ? "active" : ""}`}
              onClick={() => {
                setActive(item.label);
                setNotice(
                  item.label === "Dashboard"
                    ? ""
                    : `${item.label} module will be developed in the next stages.`
                );
              }}
            >
              <span className="nav-icon">{item.icon}</span>
              {item.label}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <button className="nav-item" onClick={() => setNotice("Settings module is coming next.")}>
            <span className="nav-icon">⚙</span>
            Settings
          </button>
          <div className="profile">
            <div className="avatar">DR</div>
            <div>
              <strong>Practitioner Name</strong>
              <span>Practitioner account</span>
            </div>
            <span className="profile-menu">•••</span>
          </div>
        </div>
      </aside>

      <section className="main-area">
        <header className="topbar">
          <div>
            <span className="breadcrumb">Workspace / </span>
            <strong>{active}</strong>
          </div>
          <div className="top-actions">
            <span className="today-label">Today · Practice workspace</span>
            <button className="icon-button" aria-label="Notifications">♧</button>
            <div className="avatar small">DR</div>
          </div>
        </header>

        <div className="page-content">
          <div className="welcome-row">
            <div>
              <span className="eyebrow">PRACTITIONER WORKSPACE</span>
              <h1>Good morning, Practitioner</h1>
              <p>Here is your practice overview for today.</p>
            </div>
            <button
              className="primary-button"
              onClick={() => setNotice("Appointment creation will be implemented in the next stage.")}
            >
              + New appointment
            </button>
          </div>

          {notice && (
            <div className="notice">
              {notice}
              <button onClick={() => setNotice("")}>×</button>
            </div>
          )}

          <div className="stats-grid">
            <article className="stat-card">
              <div className="stat-top">
                <span>Active clients</span>
                <span className="stat-icon">♙</span>
              </div>
              <strong>128</strong>
              <small>Illustrative dashboard data</small>
            </article>

            <article className="stat-card">
              <div className="stat-top">
                <span>Today&apos;s appointments</span>
                <span className="stat-icon">▦</span>
              </div>
              <strong>06</strong>
              <small>Illustrative dashboard data</small>
            </article>

            <article className="stat-card">
              <div className="stat-top">
                <span>Pending tasks</span>
                <span className="stat-icon">◷</span>
              </div>
              <strong>04</strong>
              <small>Illustrative dashboard data</small>
            </article>

            <article className="stat-card">
              <div className="stat-top">
                <span>Monthly revenue</span>
                <span className="stat-icon">₹</span>
              </div>
              <strong>₹48,500</strong>
              <small>Sample currency and amount</small>
            </article>
          </div>

          <div className="dashboard-grid">
            <section className="panel appointments-panel">
              <div className="panel-heading">
                <div>
                  <h2>Today&apos;s appointments</h2>
                  <p>Your upcoming practice schedule</p>
                </div>
                <button className="text-button" onClick={() => setActive("Appointments")}>
                  View calendar →
                </button>
              </div>

              <div className="appointment-list">
                {appointments.map((appointment) => (
                  <div className="appointment" key={appointment.time}>
                    <div className="appointment-time">{appointment.time}</div>
                    <div className="appointment-details">
                      <strong>{appointment.name}</strong>
                      <span>{appointment.type}</span>
                    </div>
                    <span className={`status ${appointment.status.toLowerCase()}`}>
                      {appointment.status}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="panel tasks-panel">
              <div className="panel-heading">
                <div>
                  <h2>Practice tasks</h2>
                  <p>Things that need attention</p>
                </div>
              </div>
              <div className="task-item">
                <span className="task-dot" />
                <div><strong>Review intake forms</strong><span>2 forms awaiting review</span></div>
              </div>
              <div className="task-item">
                <span className="task-dot amber" />
                <div><strong>Complete session notes</strong><span>2 documentation tasks</span></div>
              </div>
              <div className="task-item">
                <span className="task-dot green" />
                <div><strong>Upcoming appointments</strong><span>Confirm pending bookings</span></div>
              </div>
            </section>
          </div>

          <section className="bottom-banner">
            <div>
              <span className="eyebrow">YOUR PRACTICE, ORGANISED</span>
              <h2>A calmer way to manage your practice.</h2>
              <p>Bring appointments, client administration and practice operations together.</p>
            </div>
            <div className="banner-symbol">✳</div>
          </section>

          <footer>
            KashCare · Mental Healthcare Practice Management
            <span>Development preview · Sample data only</span>
          </footer>
        </div>
      </section>
    </main>
  );
}
