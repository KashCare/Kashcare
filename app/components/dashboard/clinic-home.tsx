'use client';

import { useState } from "react";
import { Icon } from "../home/icons";
import { sampleClients } from "../../lib/demo-data";
import { demoActions } from "../../lib/demo-store";

// Sample clinic data.
const therapists = [
  { name: "Dr. R. Sharma", clients: 18, sessions: 22, capacity: 25, phq9: -5.2, gad7: -4.1, noShow: 6, revenue: 86400 },
  { name: "Ms. A. Kapoor", clients: 14, sessions: 19, capacity: 20, phq9: -3.8, gad7: -4.6, noShow: 9, revenue: 68400 },
  { name: "Mr. V. Rao", clients: 9, sessions: 11, capacity: 20, phq9: -2.1, gad7: -1.7, noShow: 14, revenue: 39600 },
];

const clinicSchedule = [
  { time: "9:00 AM", therapist: "Ms. A. Kapoor", room: "Room 1", type: "Session" },
  { time: "10:00 AM", therapist: "Mr. V. Rao", room: "Room 2", type: "Intake" },
  { time: "11:00 AM", therapist: "Dr. R. Sharma", room: "Online", type: "Follow-up" },
  { time: "2:00 PM", therapist: "Ms. A. Kapoor", room: "Room 1", type: "Session" },
  { time: "4:30 PM", therapist: "Dr. R. Sharma", room: "Room 2", type: "Session" },
];

const rupees = (value: number) => `₹${value.toLocaleString("en-IN")}`;

export default function ClinicHome() {
  const [clientId, setClientId] = useState(sampleClients[0].id);
  const [therapist, setTherapist] = useState(therapists[1].name);
  const [assigned, setAssigned] = useState<string | null>(null);
  const totalRevenue = therapists.reduce((sum, item) => sum + item.revenue, 0);

  return (
    <div className="ka-dashboard">
      <div className="ka-page__head">
        <div>
          <p className="ka-eyebrow">Clinic admin</p>
          <h1>Demo Wellness Clinic</h1>
          <p className="ka-muted">3 therapists · 2 rooms · 1 front desk</p>
        </div>
      </div>

      <div className="ka-kpis ka-kpis--4 ka-kpis--cards">
        <div><strong>{clinicSchedule.length}</strong><span>Sessions today across the clinic</span></div>
        <div><strong>{rupees(totalRevenue)}</strong><span>Clinic revenue this month</span></div>
        <div><strong>72%</strong><span>Room use this week</span></div>
        <div><strong>9%</strong><span>No-show rate (30 days)</span></div>
      </div>

      <section className="ka-card" id="therapists" aria-labelledby="workload-title">
        <div className="ka-card__head">
          <h2 id="workload-title">Therapist workload &amp; outcomes</h2>
          <span className="ka-muted ka-small">Score changes are averages. Admins do not see session notes.</span>
        </div>
        <div className="ka-table-wrap">
          <table className="ka-table">
            <thead>
              <tr>
                <th scope="col">Therapist</th>
                <th scope="col">Clients</th>
                <th scope="col">Sessions this week</th>
                <th scope="col">Avg PHQ-9 change</th>
                <th scope="col">Avg GAD-7 change</th>
                <th scope="col">No-shows</th>
                <th scope="col">Revenue</th>
              </tr>
            </thead>
            <tbody>
              {therapists.map((item) => (
                <tr key={item.name}>
                  <th scope="row">{item.name}</th>
                  <td>{item.clients}</td>
                  <td>
                    <span className="ka-meter" aria-label={`${item.sessions} of ${item.capacity} slots`}>
                      <span style={{ width: `${(item.sessions / item.capacity) * 100}%` }} />
                    </span>
                    {item.sessions}/{item.capacity}
                  </td>
                  <td className="ka-text-good">{item.phq9}</td>
                  <td className="ka-text-good">{item.gad7}</td>
                  <td className={item.noShow > 10 ? "ka-text-bad" : undefined}>{item.noShow}%</td>
                  <td>{rupees(item.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="ka-two-col">
        <section className="ka-card" aria-labelledby="clinic-schedule-title">
          <div className="ka-card__head"><h2 id="clinic-schedule-title">Today across the clinic</h2></div>
          <ul className="ka-rows">
            {clinicSchedule.map((item) => (
              <li key={`${item.time}-${item.therapist}`}>
                <span className="ease-dash__session-time">{item.time}</span>
                <div><strong>{item.therapist}</strong><small>{item.type} · {item.room}</small></div>
              </li>
            ))}
          </ul>
        </section>

        <section className="ka-card" aria-labelledby="assign-title">
          <div className="ka-card__head"><h2 id="assign-title">Assign or transfer a client</h2></div>
          <div className="ka-card__body">
            <label className="ka-field">
              <span>Client</span>
              <select value={clientId} onChange={(event) => { setClientId(event.target.value); setAssigned(null); }}>
                {sampleClients.map((item) => <option key={item.id} value={item.id}>{item.name} (now with {item.therapist})</option>)}
              </select>
            </label>
            <label className="ka-field">
              <span>Move to</span>
              <select value={therapist} onChange={(event) => { setTherapist(event.target.value); setAssigned(null); }}>
                {therapists.map((item) => <option key={item.name}>{item.name}</option>)}
              </select>
            </label>
            <button
              type="button"
              className="ka-button ka-button--primary"
              onClick={() => {
                const client = sampleClients.find((item) => item.id === clientId);
                demoActions.recordAudit("Client transferred", `${client?.name} to ${therapist}`);
                setAssigned(`${client?.name} will move to ${therapist}. Their assessment history moves too.`);
              }}
            >
              Transfer client
            </button>
            {assigned && <p className="ka-success" role="status"><Icon name="check" /> {assigned} (demo)</p>}
          </div>
        </section>
      </div>

      <section className="ka-card" id="insights" aria-labelledby="permissions-title">
        <div className="ka-card__head"><h2 id="permissions-title">Who can see what</h2></div>
        <div className="ka-roles-grid">
          <div><strong>Clinic Admin</strong><p>All schedules, revenue, workload and score summaries. No session notes.</p></div>
          <div><strong>Therapist</strong><p>Only their own clients&apos; scores, notes and reports.</p></div>
          <div><strong>Front Desk</strong><p>Books sessions and sends assessment links. Cannot see scores or notes.</p></div>
        </div>
      </section>

      <section className="ka-card" id="revenue" aria-labelledby="clinic-revenue-title">
        <div className="ka-card__head"><h2 id="clinic-revenue-title">Revenue by therapist</h2><span className="ka-muted ka-small">This month</span></div>
        <div className="ka-card__body ka-bars">
          {therapists.map((item) => (
            <div key={item.name} className="ka-bars__row">
              <span>{item.name}</span>
              <span className="ka-meter ka-meter--lg"><span style={{ width: `${(item.revenue / therapists[0].revenue) * 100}%` }} /></span>
              <b>{rupees(item.revenue)}</b>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
