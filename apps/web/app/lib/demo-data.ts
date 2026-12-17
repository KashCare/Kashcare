// Sample data for the demo workspace. Every person here is fictional.
import { scales, type ScaleId } from "./assessments";

export type Role = "individual" | "clinic" | "institution";

export type SampleClient = {
  id: string;
  name: string;
  initials: string;
  age: number;
  therapist: string;
  concern: string;
  startedOn: string;
};

export type Submission = {
  id: string;
  clientId: string;
  scaleId: ScaleId;
  answers: number[];
  completedOn: string; // ISO date
  source: "live" | "link" | "history";
};

export const sampleClients: SampleClient[] = [
  { id: "c1", name: "Aarav M.", initials: "AM", age: 29, therapist: "Dr. R. Sharma", concern: "Low mood after job loss", startedOn: "2026-08-04" },
  { id: "c2", name: "Neha K.", initials: "NK", age: 34, therapist: "Dr. R. Sharma", concern: "Work stress and worry", startedOn: "2026-08-18" },
  { id: "c3", name: "Ishaan P.", initials: "IP", age: 21, therapist: "Ms. A. Kapoor", concern: "Exam anxiety", startedOn: "2026-09-01" },
  { id: "c4", name: "Sara R.", initials: "SR", age: 42, therapist: "Ms. A. Kapoor", concern: "Low self-esteem", startedOn: "2026-09-15" },
  { id: "c5", name: "Kabir D.", initials: "KD", age: 26, therapist: "Mr. V. Rao", concern: "Grief", startedOn: "2026-10-06" },
];

// Build an answer set that adds up to `total` (raw item values, before reverse scoring).
function answersFor(items: number, total: number, overrides: Record<number, number> = {}): number[] {
  const answers = new Array(items).fill(0);
  let remaining = total - Object.values(overrides).reduce((sum, value) => sum + value, 0);
  for (const [index, value] of Object.entries(overrides)) answers[Number(index)] = value;
  for (let round = 0; round < 3 && remaining > 0; round += 1) {
    for (let index = 0; index < items && remaining > 0; index += 1) {
      if (index in overrides) continue;
      if (answers[index] < 3) {
        answers[index] += 1;
        remaining -= 1;
      }
    }
  }
  return answers;
}

// Rosenberg: build raw answers that produce a given *scored* total.
function rosenbergFor(total: number): number[] {
  const reverse = new Set((scales.rses.reverseItems ?? []).map((item) => item - 1));
  const scored = answersFor(10, total);
  return scored.map((value, index) => (reverse.has(index) ? 3 - value : value));
}

const history = (
  clientId: string,
  scaleId: ScaleId,
  entries: [string, number, Record<number, number>?][],
): Submission[] =>
  entries.map(([completedOn, total, overrides], index) => ({
    id: `h-${clientId}-${scaleId}-${index}`,
    clientId,
    scaleId,
    completedOn,
    source: "history",
    // PHQ-9 item 9 stays 0 unless a sample deliberately sets it, so only intended entries raise a risk flag.
    answers: scaleId === "rses"
      ? rosenbergFor(total)
      : answersFor(scaleId === "phq9" ? 9 : 7, total, scaleId === "phq9" ? { 8: 0, ...overrides } : overrides),
  }));

export const historySubmissions: Submission[] = [
  ...history("c1", "phq9", [["2026-08-04", 19], ["2026-08-18", 17], ["2026-09-01", 15], ["2026-09-15", 13], ["2026-10-06", 11], ["2026-10-27", 9], ["2026-11-17", 7], ["2026-12-01", 6]]),
  ...history("c1", "gad7", [["2026-08-04", 12], ["2026-09-01", 10], ["2026-10-06", 8], ["2026-11-17", 6]]),
  ...history("c2", "gad7", [["2026-08-18", 16], ["2026-09-01", 15], ["2026-09-29", 13], ["2026-10-27", 11], ["2026-11-24", 9]]),
  ...history("c2", "phq9", [["2026-08-18", 9], ["2026-10-27", 8], ["2026-12-08", 12, { 8: 1 }]]),
  ...history("c3", "gad7", [["2026-09-01", 14], ["2026-10-01", 15], ["2026-11-03", 12], ["2026-12-02", 10]]),
  ...history("c4", "rses", [["2026-09-15", 11], ["2026-10-13", 13], ["2026-11-10", 15], ["2026-12-03", 17]]),
  ...history("c5", "phq9", [["2026-10-06", 16], ["2026-11-03", 14], ["2026-12-01", 14]]),
];

// Assessments sent but not yet completed.
export const samplePending = [
  { id: "p1", clientId: "c3", scaleId: "phq9" as ScaleId, sentOn: "2026-12-07", method: "WhatsApp" },
  { id: "p2", clientId: "c5", scaleId: "gad7" as ScaleId, sentOn: "2026-12-05", method: "Email" },
  { id: "p3", clientId: "c4", scaleId: "rses" as ScaleId, sentOn: "2026-12-08", method: "Link" },
];

export function clientById(id: string): SampleClient | undefined {
  return sampleClients.find((client) => client.id === id);
}

export function formatDate(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${day} ${months[month - 1]} ${year}`;
}

/* ---------- Sessions, notes, treatment plans, payments, worksheets ---------- */

export type SessionStatus = "scheduled" | "completed" | "cancelled" | "no-show";
export type SessionMode = "Online" | "In person";

export type Session = {
  id: string;
  clientId: string;
  date: string; // YYYY-MM-DD
  start: string; // HH:MM, 24h
  minutes: number;
  type: "Intake" | "Session" | "Follow-up" | "Review";
  mode: SessionMode;
  status: SessionStatus;
  fee: number;
};

export type SoapNote = {
  subjective: string;
  objective: string;
  assessment: string;
  plan: string;
  presentingProblem?: string;
  screeningMeasures?: string;
  sessionFocus?: string;
  treatmentPlan?: string;
  symptomsIcd10?: string;
  interventionUsed?: string;
  progressResponse?: "Improved" | "Stable" | "Worsened" | "";
  riskStatus?: "Low" | "Medium" | "High" | "";
  mentalStateExamination?: string;
  behavioralHealthHistory?: string;
  medicalHistory?: string;
  medications?: string;
  substanceUse?: string;
  familyHealthHistory?: string;
  signed: boolean;
  updatedAt: string;
};

export type Goal = {
  id: string;
  title: string;
  measure: string;
  progress: number; // 0-100
  status: "on-track" | "needs-attention" | "achieved";
};

export type Invoice = {
  id: string;
  number: string;
  clientId: string;
  issuedOn: string;
  dueOn: string;
  amount: number;
  item: string;
  status: "paid" | "due" | "overdue";
  method?: "UPI" | "Card" | "Cash" | "Bank transfer";
};

export type Assignment = {
  id: string;
  clientId: string;
  activityId: string;
  title: string;
  assignedOn: string;
  dueOn: string;
  status: "assigned" | "completed";
};

export const DEMO_TODAY = "2026-12-09";

// Weekly working hours used to show bookable slots (0 = Sunday).
export const workingHours: Record<number, [number, number][]> = {
  1: [[10, 13], [16, 20]],
  2: [[10, 13], [16, 20]],
  3: [[10, 13], [16, 20]],
  4: [[10, 13], [16, 20]],
  5: [[10, 13], [16, 19]],
  6: [[10, 13]],
};

export const sampleSessions: Session[] = [
  { id: "ss1", clientId: "c1", date: "2026-12-01", start: "11:00", minutes: 50, type: "Session", mode: "Online", status: "completed", fee: 1800 },
  { id: "ss2", clientId: "c2", date: "2026-12-02", start: "17:00", minutes: 50, type: "Session", mode: "In person", status: "completed", fee: 1800 },
  { id: "ss3", clientId: "c3", date: "2026-12-02", start: "18:00", minutes: 50, type: "Session", mode: "Online", status: "completed", fee: 1500 },
  { id: "ss4", clientId: "c4", date: "2026-12-03", start: "12:00", minutes: 50, type: "Session", mode: "In person", status: "completed", fee: 1800 },
  { id: "ss5", clientId: "c5", date: "2026-12-04", start: "16:00", minutes: 50, type: "Session", mode: "Online", status: "no-show", fee: 1500 },
  { id: "ss6", clientId: "c1", date: "2026-12-07", start: "11:00", minutes: 50, type: "Session", mode: "Online", status: "completed", fee: 1800 },
  { id: "ss7", clientId: "c2", date: "2026-12-08", start: "17:00", minutes: 50, type: "Review", mode: "In person", status: "completed", fee: 1800 },
  { id: "ss8", clientId: "c1", date: "2026-12-09", start: "11:00", minutes: 50, type: "Follow-up", mode: "Online", status: "scheduled", fee: 1800 },
  { id: "ss9", clientId: "c2", date: "2026-12-09", start: "16:00", minutes: 50, type: "Session", mode: "In person", status: "scheduled", fee: 1800 },
  { id: "ss10", clientId: "c4", date: "2026-12-10", start: "12:00", minutes: 50, type: "Session", mode: "In person", status: "scheduled", fee: 1800 },
  { id: "ss11", clientId: "c3", date: "2026-12-10", start: "18:00", minutes: 50, type: "Session", mode: "Online", status: "scheduled", fee: 1500 },
  { id: "ss12", clientId: "c5", date: "2026-12-11", start: "16:00", minutes: 50, type: "Session", mode: "Online", status: "scheduled", fee: 1500 },
  { id: "ss13", clientId: "c1", date: "2026-12-14", start: "11:00", minutes: 50, type: "Session", mode: "Online", status: "scheduled", fee: 1800 },
  { id: "ss14", clientId: "c2", date: "2026-12-16", start: "17:00", minutes: 50, type: "Session", mode: "In person", status: "scheduled", fee: 1800 },
];

export const sampleNotes: Record<string, SoapNote> = {
  ss1: {
    subjective: "Reports sleeping 6–7 hours most nights. Mood \"a bit lighter\" since restarting morning walks.",
    objective: "Engaged, good eye contact, affect brighter than last session. PHQ-9 6 (mild).",
    assessment: "Steady improvement in low mood; behavioural activation is helping.",
    plan: "Continue activity scheduling. Add one social activity this week. Repeat PHQ-9 in 2 weeks.",
    signed: true,
    updatedAt: "2026-12-01T12:05:00",
  },
  ss2: {
    subjective: "Work deadlines causing worry most evenings. Tried the worry-time exercise twice.",
    objective: "Restless at start, settled after breathing practice. GAD-7 9 (mild).",
    assessment: "Worry reducing with structured worry time; sleep still affected.",
    plan: "Continue worry time daily. Introduce wind-down routine. Assign sleep diary.",
    signed: true,
    updatedAt: "2026-12-02T18:00:00",
  },
  ss6: {
    subjective: "Had a difficult weekend after a rejection email. Felt low for two days.",
    objective: "Tearful briefly, recovered within session. No safety concerns raised.",
    assessment: "Setback linked to a specific trigger; coping skills used partly.",
    plan: "Review coping plan. Practise self-compassion exercise.",
    signed: false,
    updatedAt: "2026-12-07T12:00:00",
  },
};

export const sampleGoals: Record<string, Goal[]> = {
  c1: [
    { id: "g1", title: "Reduce depressive symptoms", measure: "PHQ-9 below 5 for 4 weeks", progress: 70, status: "on-track" },
    { id: "g2", title: "Rebuild daily routine", measure: "Morning walk 5 days a week", progress: 80, status: "on-track" },
    { id: "g3", title: "Return to job search", measure: "3 applications a week", progress: 35, status: "needs-attention" },
  ],
  c2: [
    { id: "g4", title: "Manage work-related worry", measure: "GAD-7 below 8", progress: 55, status: "on-track" },
    { id: "g5", title: "Improve sleep", measure: "7 hours on 5 nights a week", progress: 30, status: "needs-attention" },
  ],
  c3: [{ id: "g6", title: "Cope with exam anxiety", measure: "Use grounding before each exam", progress: 45, status: "on-track" }],
  c4: [{ id: "g7", title: "Strengthen self-esteem", measure: "Rosenberg 18 or above", progress: 85, status: "on-track" }],
  c5: [{ id: "g8", title: "Process grief at own pace", measure: "Attend sessions fortnightly", progress: 40, status: "needs-attention" }],
};

export const sampleInvoices: Invoice[] = [
  { id: "i1", number: "KC-1041", clientId: "c1", issuedOn: "2026-12-01", dueOn: "2026-12-08", amount: 1800, item: "Session · 1 Dec", status: "paid", method: "UPI" },
  { id: "i2", number: "KC-1042", clientId: "c2", issuedOn: "2026-12-02", dueOn: "2026-12-09", amount: 1800, item: "Session · 2 Dec", status: "paid", method: "Card" },
  { id: "i3", number: "KC-1043", clientId: "c3", issuedOn: "2026-12-02", dueOn: "2026-12-09", amount: 1500, item: "Session · 2 Dec", status: "due" },
  { id: "i4", number: "KC-1044", clientId: "c4", issuedOn: "2026-11-20", dueOn: "2026-11-27", amount: 6400, item: "4-session package", status: "overdue" },
  { id: "i5", number: "KC-1045", clientId: "c5", issuedOn: "2026-11-24", dueOn: "2026-12-01", amount: 1500, item: "Session · 24 Nov", status: "overdue" },
  { id: "i6", number: "KC-1046", clientId: "c1", issuedOn: "2026-12-07", dueOn: "2026-12-14", amount: 1800, item: "Session · 7 Dec", status: "due" },
  { id: "i7", number: "KC-1047", clientId: "c2", issuedOn: "2026-12-08", dueOn: "2026-12-15", amount: 1800, item: "Review · 8 Dec", status: "paid", method: "UPI" },
];

export const samplePackages = [
  { clientId: "c1", name: "8-session package", total: 8, used: 6 },
  { clientId: "c4", name: "4-session package", total: 4, used: 1 },
  { clientId: "c2", name: "8-session package", total: 8, used: 3 },
];

export const sampleAssignments: Assignment[] = [
  { id: "w1", clientId: "c1", activityId: "small-steps", title: "Plan one small step", assignedOn: "2026-12-01", dueOn: "2026-12-07", status: "completed" },
  { id: "w2", clientId: "c1", activityId: "coping-plan", title: "My coping plan", assignedOn: "2026-12-07", dueOn: "2026-12-14", status: "assigned" },
  { id: "w3", clientId: "c2", activityId: "breathing-pause", title: "Mindful breathing pause", assignedOn: "2026-12-02", dueOn: "2026-12-09", status: "completed" },
  { id: "w4", clientId: "c3", activityId: "five-senses", title: "Grounding with the five senses", assignedOn: "2026-12-02", dueOn: "2026-12-10", status: "assigned" },
];

export const rupees = (value: number) => `₹${value.toLocaleString("en-IN")}`;

export function formatTime(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "pm" : "am";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${hour}${suffix}` : `${hour}:${String(m).padStart(2, "0")}${suffix}`;
}
