import { Icon } from "./icons";

const sessions = [
  { time: "10:00", name: "Aarav S.", type: "Follow-up · Video", state: "Confirmed" },
  { time: "12:30", name: "Riya K.", type: "Intake · In person", state: "Paid" },
  { time: "17:00", name: "Kabir M.", type: "Session · Video", state: "Reminder sent" },
];

export default function PhoneMockup() {
  return (
    <div className="kc-phone" role="img" aria-label="Illustrative KashCare app preview with sample data">
      <div className="kc-phone__notch" />
      <div className="kc-phone__screen">
        <div className="kc-app-top">
          <div>
            <small>Thursday</small>
            <strong>Good morning 👋</strong>
          </div>
          <span className="kc-app-avatar">DS</span>
        </div>

        <div className="kc-app-stats">
          <div>
            <small>Today</small>
            <strong>3 sessions</strong>
          </div>
          <div>
            <small>Collected</small>
            <strong>₹5,400</strong>
          </div>
        </div>

        <p className="kc-app-label">Up next</p>
        <ul className="kc-app-list">
          {sessions.map((s) => (
            <li key={s.time}>
              <span className="kc-app-time">{s.time}</span>
              <span className="kc-app-who">
                <strong>{s.name}</strong>
                <small>{s.type}</small>
              </span>
              <span className="kc-app-state">{s.state}</span>
            </li>
          ))}
        </ul>

        <div className="kc-app-nav" aria-hidden="true">
          <Icon name="calendar" />
          <Icon name="clients" />
          <Icon name="rupee" />
          <Icon name="chart" />
        </div>
      </div>
    </div>
  );
}
