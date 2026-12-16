'use client';

import { useState } from "react";
import { Icon } from "../home/icons";
import { demoActions } from "../../lib/demo-store";

const MIN_GROUP_SIZE = 5;

// Sample campaign and anonymised aggregate data.
const campaigns = [
  { id: "g10", name: "Grade 10 · GAD-7 pre-exam screen", students: 120, minors: true, consent: 104, completed: 91, status: "Open until 15 Dec" },
  { id: "g8", name: "Grade 8 · SDQ wellbeing check", students: 96, minors: true, consent: 71, completed: 40, status: "Open until 20 Dec" },
  { id: "ug1", name: "First-year college · PHQ-9", students: 60, minors: false, consent: 60, completed: 52, status: "Closed" },
];

const wellbeing = [
  { group: "Grade 10 A", responses: 31, moderatePlus: 29 },
  { group: "Grade 10 B", responses: 28, moderatePlus: 21 },
  { group: "Grade 10 C", responses: 29, moderatePlus: 34 },
  { group: "Grade 10 D (new)", responses: 3, moderatePlus: 33 },
];

type Referral = { id: string; from: string; student: string; concern: string; received: string };
const initialReferrals: Referral[] = [
  { id: "r1", from: "Class teacher, 10 B", student: "Student R. (10 B)", concern: "Withdrawn in class and missing homework for 2 weeks", received: "Today" },
  { id: "r2", from: "Sports coach", student: "Student K. (9 A)", concern: "Seemed very anxious before matches; mentioned not sleeping", received: "Yesterday" },
];

const escalation = [
  { step: "Counsellor alerted", detail: "Screening flag for a Grade 10 student · 8 Dec, 10:14", done: true },
  { step: "Designated safeguarding lead informed", detail: "Ms. P. Menon · 8 Dec, 10:40", done: true },
  { step: "Parent contacted and safety plan agreed", detail: "Waiting · due today", done: false },
];

const exams = [
  { name: "Mid-term exams", dates: "12–19 Jan 2027", plan: "Re-screen Grade 10 on 5 Jan and 26 Jan" },
  { name: "Board exams", dates: "Feb–Mar 2027", plan: "Not scheduled yet" },
];

export default function InstitutionHome() {
  const [referrals, setReferrals] = useState(initialReferrals);
  const [teacherNote, setTeacherNote] = useState("");
  const [submitted, setSubmitted] = useState(false);

  return (
    <div className="ka-dashboard">
      <div className="ka-page__head">
        <div>
          <p className="ka-eyebrow">Institution counsellor</p>
          <h1>Student wellbeing</h1>
          <p className="ka-muted">Demo Public School · Counselling cell</p>
        </div>
      </div>

      <div className="ka-kpis ka-kpis--4 ka-kpis--cards">
        <div><strong>3</strong><span>Screening campaigns this term</span></div>
        <div><strong>{referrals.length}</strong><span>New teacher referrals</span></div>
        <div><strong>1</strong><span>Open risk escalation</span></div>
        <div><strong>91%</strong><span>Consent recorded (under-18s)</span></div>
      </div>

      <section className="ka-card" id="campaigns" aria-labelledby="campaigns-title">
        <div className="ka-card__head">
          <h2 id="campaigns-title">Screening campaigns</h2>
          <span className="ka-muted ka-small">Under 18: parent or guardian consent is needed before a student can start.</span>
        </div>
        <ul className="ka-rows">
          {campaigns.map((item) => (
            <li key={item.id} className="ka-campaign">
              <div>
                <strong>{item.name}</strong>
                <small>{item.students} students · {item.status} · {item.minors ? "Guardian consent" : "Self consent (18+)"}</small>
              </div>
              <div className="ka-campaign__bars">
                <span>Consent {item.consent}/{item.students}</span>
                <span className="ka-meter"><span style={{ width: `${(item.consent / item.students) * 100}%` }} /></span>
                <span>Completed {item.completed}/{item.consent}</span>
                <span className="ka-meter ka-meter--green"><span style={{ width: `${(item.completed / item.consent) * 100}%` }} /></span>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <div className="ka-two-col">
        <section className="ka-card" aria-labelledby="wellbeing-title">
          <div className="ka-card__head">
            <h2 id="wellbeing-title">Anonymised wellbeing · Grade 10</h2>
            <span className="ka-tag">GAD-7 · this term</span>
          </div>
          <div className="ka-card__body">
            <p className="ka-muted ka-small">% of students in the moderate or severe anxiety band (score 10+). No names are shown. Groups under {MIN_GROUP_SIZE} are hidden.</p>
            <div className="ka-bars">
              {wellbeing.map((row) => (
                <div key={row.group} className="ka-bars__row">
                  <span>{row.group}</span>
                  {row.responses < MIN_GROUP_SIZE ? (
                    <span className="ka-muted ka-small ka-bars__hidden">Hidden: fewer than {MIN_GROUP_SIZE} responses</span>
                  ) : (
                    <>
                      <span className="ka-meter ka-meter--lg ka-meter--amber"><span style={{ width: `${row.moderatePlus}%` }} /></span>
                      <b>{row.moderatePlus}% <small>of {row.responses}</small></b>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="ka-card" aria-labelledby="escalation-title">
          <div className="ka-card__head">
            <h2 id="escalation-title">Risk escalation</h2>
            <span className="ka-tag ka-tag--danger">1 open</span>
          </div>
          <ol className="ka-steps">
            {escalation.map((item) => (
              <li key={item.step} className={item.done ? "is-done" : "is-current"}>
                <span aria-hidden="true">{item.done ? <Icon name="check" /> : "!"}</span>
                <div><strong>{item.step}</strong><small>{item.detail}</small></div>
              </li>
            ))}
          </ol>
          <p className="ka-muted ka-small ka-card__body">Every action is logged. Individual results are visible only to the assigned counsellor.</p>
        </section>
      </div>

      <div className="ka-two-col">
        <section className="ka-card" id="referrals" aria-labelledby="referrals-title">
          <div className="ka-card__head"><h2 id="referrals-title">Teacher referrals</h2></div>
          {referrals.length === 0 ? (
            <p className="ka-empty">No new referrals.</p>
          ) : (
            <ul className="ka-rows">
              {referrals.map((item) => (
                <li key={item.id}>
                  <span className="ka-avatar"><Icon name="alert" /></span>
                  <div><strong>{item.student}</strong><small>{item.concern} · from {item.from} · {item.received}</small></div>
                  <button
                    type="button"
                    className="ka-button"
                    onClick={() => {
                      demoActions.recordAudit("Referral accepted", item.student);
                      setReferrals((list) => list.filter((entry) => entry.id !== item.id));
                    }}
                  >
                    Accept
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="ka-card__body ka-referral-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (!teacherNote.trim()) return;
              setSubmitted(true);
              setTeacherNote("");
            }}
          >
            <label className="ka-field">
              <span>Teacher view: &ldquo;I&apos;m concerned about a student&rdquo;</span>
              <textarea rows={2} value={teacherNote} onChange={(event) => { setTeacherNote(event.target.value); setSubmitted(false); }} placeholder="What have you noticed? Teachers can refer but cannot see results." />
            </label>
            <button type="submit" className="ka-button">Send to counsellor</button>
            {submitted && <p className="ka-success" role="status"><Icon name="check" /> Sent to the counsellor&apos;s queue (demo).</p>}
          </form>
        </section>

        <section className="ka-card" aria-labelledby="exams-title">
          <div className="ka-card__head"><h2 id="exams-title">Exam calendar</h2></div>
          <ul className="ka-rows">
            {exams.map((item) => (
              <li key={item.name}>
                <span className="ka-avatar"><Icon name="calendar" /></span>
                <div><strong>{item.name} · {item.dates}</strong><small>{item.plan}</small></div>
              </li>
            ))}
          </ul>
          <p className="ka-muted ka-small ka-card__body">Schedule a screen before and after each exam period to see the change.</p>
        </section>
      </div>
    </div>
  );
}
