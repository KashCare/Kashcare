import type { DataRequest, DataRequestsPageData, PrivacySettings, AssessmentDefinition, AuditEvent, AvailabilityPageData, BookingRequest, CalendarPageData, CalendarParticipant, CalendarSession, ClientOption, ConsentRecord, SessionMode, TimeOff, WaitlistEntry, AssessmentResult, ClientListItem, ClientProfileData, Clinician, EpisodePageData, NoteDetail, NotePageData, PracticeContext, TodayData, TreatmentPlan } from "@/app/lib/practice-types";
import { EMPTY_INTAKE } from "@/app/lib/validation/clients";
import type { PublicBookingPage, PublicSlot } from "@/app/lib/server/booking";

/**
 * Fictional records for the dev-only preview route. No real people: names
 * are invented and ids are fixed placeholders.
 */

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const PREVIEW_DAY = "2026-12-14";
export const PREVIEW_NOW = new Date("2026-12-14T08:15:00+05:30");

export const practice: PracticeContext = {
  tenantId: id(1),
  tenantName: "Chinar Wellness Clinic (preview)",
  tenantType: "clinic",
  roles: ["clinician"],
  userId: id(10),
};
export const adminPractice: PracticeContext = { ...practice, roles: ["clinic_admin"], userId: id(11) };

export const clinicians: Clinician[] = [
  { id: id(10), name: "Dr. Mehr Example" },
  { id: id(12), name: "Rafiq Placeholder" },
];

const at = (time: string) => `${PREVIEW_DAY}T${time}:00+05:30`;

export const today: TodayData = {
  practice,
  userName: "Dr. Mehr Example",
  day: PREVIEW_DAY,
  sessions: [
    { sessionId: id(100), startsAt: at("09:30"), endsAt: at("10:20"), mode: "in_person", status: "completed", clinicianId: id(10), clinicianName: "Dr. Mehr Example", clientId: id(200), clientName: "Asha Fictional", episodeId: id(300), noteStatus: "draft" },
    { sessionId: id(101), startsAt: at("11:00"), endsAt: at("11:50"), mode: "video", status: "scheduled", clinicianId: id(10), clinicianName: "Dr. Mehr Example", clientId: id(201), clientName: "Bilal Sample", episodeId: id(301), noteStatus: null },
    { sessionId: id(102), startsAt: at("15:30"), endsAt: at("16:20"), mode: "phone", status: "scheduled", clinicianId: id(10), clinicianName: "Dr. Mehr Example", clientId: id(202), clientName: "Zoya Testcase", episodeId: null, noteStatus: null },
  ],
  noteQueue: [
    { noteId: id(400), sessionId: id(100), sessionAt: at("09:30"), clientId: id(200), clientName: "Asha Fictional", episodeId: id(300), state: "draft", overdue: false },
    { noteId: null, sessionId: id(103), sessionAt: "2026-12-10T16:00:00+05:30", clientId: id(203), clientName: "Imran Demo", episodeId: id(303), state: "missing", overdue: true },
  ],
  backlog: null,
  consentGaps: [{ clientId: id(202), clientName: "Zoya Testcase", missing: ["therapy", "data_processing"] }],
  followUps: [{ clientId: id(204), clientName: "Kavya Mock", clinicianName: "Rafiq Placeholder", lastSessionAt: "2026-11-12T10:00:00+05:30" }],
  overdueInvoices: null,
};

export const adminToday: TodayData = {
  ...today,
  practice: adminPractice,
  userName: "Nusrat Admin",
  noteQueue: null,
  backlog: [
    { clinicianId: id(10), clinicianName: "Dr. Mehr Example", unsigned: 1, overdue: 1, missing: 1 },
    { clinicianId: id(12), clinicianName: "Rafiq Placeholder", unsigned: 3, overdue: 0, missing: 0 },
  ],
  overdueInvoices: [
    { invoiceId: id(500), number: "INV-00012", clientId: id(201), clientName: "Bilal Sample", totalPaise: 250000, paidPaise: 100000, dueOn: "2026-12-01", daysOverdue: 13 },
  ],
};

export const clients: ClientListItem[] = [
  { id: id(200), code: "C-0001", name: "Asha Fictional", status: "active", clinicianId: id(10), clinicianName: "Dr. Mehr Example", phone: null, language: "Kashmiri", nextSessionAt: "2026-12-21T09:30:00+05:30", lastSessionAt: at("09:30"), therapyConsent: "granted" },
  { id: id(201), code: "C-0002", name: "Bilal Sample", status: "active", clinicianId: id(10), clinicianName: "Dr. Mehr Example", phone: null, language: "Urdu", nextSessionAt: at("11:00"), lastSessionAt: "2026-12-07T11:00:00+05:30", therapyConsent: "granted" },
  { id: id(202), code: "C-0003", name: "Zoya Testcase", status: "active", clinicianId: id(12), clinicianName: "Rafiq Placeholder", phone: null, language: "English", nextSessionAt: at("15:30"), lastSessionAt: null, therapyConsent: null },
  { id: id(204), code: "C-0005", name: "Kavya Mock", status: "active", clinicianId: id(12), clinicianName: "Rafiq Placeholder", phone: null, language: "Hindi", nextSessionAt: null, lastSessionAt: "2026-11-12T10:00:00+05:30", therapyConsent: "pending" },
];

export const profile: ClientProfileData = {
  practice,
  client: {
    id: id(200), code: "C-0001", firstName: "Asha", lastName: "Fictional", preferredName: null, dateOfBirth: "2010-04-02", gender: "Female",
    phone: "+91 90000 00001", email: null, preferredLanguage: "Kashmiri", referralSource: "School counsellor",
    emergencyContactName: "Parveen Fictional", emergencyContactPhone: "+91 90000 00002", emergencyContactRelation: "Mother",
    status: "active", primaryClinicianId: id(10), archivedAt: null, dischargedAt: null, createdAt: "2026-11-02T10:00:00+05:30",
    erasureRequestedAt: null, retainUntil: null,
  },
  clinicianName: "Dr. Mehr Example",
  guardians: [{ linkId: id(600), guardianId: id(601), name: "Parveen Fictional", relationship: "Mother", phone: "+91 90000 00002", email: null, hasLegalAuthority: true }],
  consents: { therapy: "granted", data_processing: "granted", information_sharing: null, telehealth: "pending" },
  consentHistory: [] as ConsentRecord[],
  episodes: [
    { id: id(300), status: "open", startDate: "2026-11-02", endDate: null, clinicianId: id(10), clinicianName: "Dr. Mehr Example", unsignedNotes: 1, canOpen: true },
    { id: id(299), status: "closed", startDate: "2025-06-10", endDate: "2025-10-01", clinicianId: id(12), clinicianName: "Rafiq Placeholder", unsignedNotes: 0, canOpen: false },
  ],
  nextSessionAt: "2026-12-21T09:30:00+05:30",
  clinicians,
  permissions: { edit: true, archive: true, discharge: true, reactivate: false, openEpisode: false, assignClinician: false, manageConsent: true, viewAudit: false, exportData: true, logRequest: true },
};

export const episode: EpisodePageData = {
  practice,
  clientName: "Asha Fictional",
  clientCode: "C-0001",
  clientStatus: "active",
  episode: { id: id(300), clientId: id(200), status: "open", startDate: "2026-11-02", endDate: null, presentingConcern: "Fictional preview text: low mood around exams and trouble sleeping.", dischargeSummary: null, clinicianId: id(10) },
  clinicianName: "Dr. Mehr Example",
  intake: {
    id: id(401),
    status: "draft",
    isMine: true,
    signedAt: null,
    content: { ...EMPTY_INTAKE, presentingConcerns: "Fictional preview text only.", risk: { ...EMPTY_INTAKE.risk, suicidalThoughts: "none", clinicianJudgement: "low" } },
  },
  tab: "overview",
  hasIntake: true,
  notes: [
    { id: id(400), template: "soap", status: "draft", authorId: id(10), authorName: "Dr. Mehr Example", sessionId: id(100), sessionStartsAt: at("09:30"), amendsNoteId: null, createdAt: at("10:25"), updatedAt: at("10:40"), signedAt: null },
    { id: id(402), template: "dap", status: "signed", authorId: id(10), authorName: "Dr. Mehr Example", sessionId: id(104), sessionStartsAt: "2026-12-07T09:30:00+05:30", amendsNoteId: null, createdAt: "2026-12-07T10:30:00+05:30", updatedAt: "2026-12-07T10:45:00+05:30", signedAt: "2026-12-07T10:45:00+05:30" },
    { id: id(403), template: "free_form", status: "signed", authorId: id(10), authorName: "Dr. Mehr Example", sessionId: null, sessionStartsAt: null, amendsNoteId: id(402), createdAt: "2026-12-08T09:00:00+05:30", updatedAt: "2026-12-08T09:05:00+05:30", signedAt: "2026-12-08T09:05:00+05:30" },
    { id: id(401), template: "intake", status: "draft", authorId: id(10), authorName: "Dr. Mehr Example", sessionId: null, sessionStartsAt: null, amendsNoteId: null, createdAt: "2026-11-02T11:00:00+05:30", updatedAt: "2026-11-02T11:00:00+05:30", signedAt: null },
  ],
  sessionOptions: null,
  plan: null,
  assessments: null,
  assignments: [
    { id: id(700), clinicianId: id(12), clinicianName: "Rafiq Placeholder", from: "2026-11-02", to: "2026-11-20", reason: null },
    { id: id(701), clinicianId: id(10), clinicianName: "Dr. Mehr Example", from: "2026-11-20", to: null, reason: "Rafiq's caseload is full" },
  ],
  consents: profile.consents,
  clinicians,
  canTransfer: true,
};

export const plan: TreatmentPlan = {
  id: id(800),
  status: "active",
  reviewDate: "2026-12-12",
  createdAt: "2026-11-05T10:00:00+05:30",
  updatedAt: "2026-12-07T10:45:00+05:30",
  goals: [
    { id: id(801), description: "Sleep at least 6 hours on most nights (fictional)", interventions: "Sleep diary; wind-down routine.", targetDate: "2027-01-15", status: "active", progress: 40, updatedAt: "2026-12-07T10:45:00+05:30", linkedNotes: 2 },
    { id: id(802), description: "Attend all exams this term (fictional)", interventions: null, targetDate: "2026-12-20", status: "active", progress: 70, updatedAt: "2026-12-07T10:45:00+05:30", linkedNotes: 1 },
    { id: id(803), description: "Reconnect with one friend weekly (fictional)", interventions: null, targetDate: null, status: "achieved", progress: 100, updatedAt: "2026-11-28T10:45:00+05:30", linkedNotes: 3 },
  ],
};

const option = (value: number, label: string) => ({ value, label });
const frequency = [option(0, "Not at all"), option(1, "Several days"), option(2, "More than half the days"), option(3, "Nearly every day")];
export const definitions: AssessmentDefinition[] = [
  { id: "00000000-0000-4000-8000-000000000007", code: "gad7", name: "Generalized Anxiety Disorder-7", stem: "Over the last 2 weeks, how often have you been bothered by the following problems?", items: Array.from({ length: 7 }, (_, i) => ({ id: `q${i + 1}`, text: `GAD-7 item ${i + 1} (preview text)` })), options: frequency, itemMax: 3, maxScore: 21 },
  { id: "00000000-0000-4000-8000-000000000009", code: "phq9", name: "Patient Health Questionnaire-9", stem: "Over the last 2 weeks, how often have you been bothered by any of the following problems?", items: Array.from({ length: 9 }, (_, i) => ({ id: `q${i + 1}`, text: `PHQ-9 item ${i + 1} (preview text)` })), options: frequency, itemMax: 3, maxScore: 27 },
];
const phq = (n: number, date: string, total: number, band: string): AssessmentResult => ({
  id: id(900 + n), assessmentId: definitions[1].id, code: "phq9", name: definitions[1].name, totalScore: total, maxScore: 27, severityBand: band,
  answers: Array.from({ length: 9 }, (_, i) => Math.min(3, Math.max(0, Math.round(total / 9) + (i % 2)))).map((v, i, a) => (i === 8 ? total - a.slice(0, 8).reduce((x, y) => x + y, 0) : v)).map((v) => Math.max(0, Math.min(3, v))),
  administeredAt: date, administeredBy: id(10), administeredByName: "Dr. Mehr Example",
});
export const results: AssessmentResult[] = [phq(3, "2026-12-07T09:40:00+05:30", 9, "Mild"), phq(2, "2026-11-23T09:40:00+05:30", 13, "Moderate"), phq(1, "2026-11-05T09:40:00+05:30", 17, "Moderately severe")];

const signedDap: NoteDetail = {
  id: id(402), template: "dap", status: "signed", authorId: id(10), authorName: "Dr. Mehr Example", sessionId: id(104), amendsNoteId: null,
  content: { data: "Fictional preview text: client reported two nights of better sleep.", assessment: "Fictional preview text.", plan: "Continue sleep diary; review next week.", goalIds: [id(801)] },
  createdAt: "2026-12-07T10:30:00+05:30", updatedAt: "2026-12-07T10:45:00+05:30", signedAt: "2026-12-07T10:45:00+05:30",
};
const noteBase = { practice, clientName: "Asha Fictional", clientCode: "C-0001", episode: { id: id(300), clientId: id(200), status: "open" as const, startDate: "2026-11-02" }, sessionOptions: [{ sessionId: id(100), startsAt: at("09:30"), endsAt: at("10:20"), mode: "in_person" as const, status: "completed" as const, clinicianName: "Dr. Mehr Example", noteId: id(400) }, { sessionId: id(104), startsAt: "2026-12-07T09:30:00+05:30", endsAt: "2026-12-07T10:20:00+05:30", mode: "in_person" as const, status: "completed" as const, clinicianName: "Dr. Mehr Example", noteId: id(402) }], goals: plan.goals };

export const noteDraft: NotePageData = {
  ...noteBase,
  note: { id: id(400), template: "soap", status: "draft", authorId: id(10), authorName: "Dr. Mehr Example", sessionId: id(100), amendsNoteId: null, content: { subjective: "Fictional preview text.", objective: "", assessment: "", plan: "", goalIds: [id(802)] }, createdAt: at("10:25"), updatedAt: at("10:40"), signedAt: null },
  draft: { template: "soap", sessionId: id(100), amendsNoteId: null },
  parent: null,
  amendments: [],
  canWrite: true,
  canAmend: false,
};

export const noteSigned: NotePageData = {
  ...noteBase,
  note: signedDap,
  draft: { template: "dap", sessionId: id(104), amendsNoteId: null },
  parent: null,
  amendments: [{ id: id(403), template: "free_form", status: "signed", authorId: id(10), authorName: "Dr. Mehr Example", sessionId: null, amendsNoteId: id(402), content: { text: "Fictional correction: the session lasted 40 minutes, not 50." }, createdAt: "2026-12-08T09:00:00+05:30", updatedAt: "2026-12-08T09:05:00+05:30", signedAt: "2026-12-08T09:05:00+05:30" }],
  canWrite: false,
  canAmend: true,
};

export const noteAmend: NotePageData = {
  ...noteBase,
  note: null,
  draft: { template: "free_form", sessionId: null, amendsNoteId: id(402) },
  parent: signedDap,
  amendments: [],
  canWrite: true,
  canAmend: false,
};

export const noteBaseSessions = noteBase.sessionOptions;

const consent = (n: number, fields: Partial<ConsentRecord>): ConsentRecord => ({
  id: id(n), type: "therapy", status: "granted", method: "in_person_signature", givenBy: "guardian", guardianId: id(601), guardianName: "Parveen Fictional",
  templateVersion: "therapy-v1", language: "en", grantedAt: "2026-11-02T10:30:00+05:30", revokedAt: null, revokeReason: null, recordedByName: "Dr. Mehr Example", createdAt: "2026-11-02T10:30:00+05:30",
  ...fields,
});
profile.consentHistory = [
  consent(900, {}),
  consent(901, { type: "data_processing", templateVersion: "data_processing-v2", language: "hi" }),
  consent(902, { type: "telehealth", status: "pending", method: null, grantedAt: null, templateVersion: "telehealth-v1", createdAt: "2026-12-07T10:00:00+05:30" }),
  consent(903, { type: "information_sharing", status: "revoked", templateVersion: "information_sharing-v1", grantedAt: "2026-11-02T10:35:00+05:30", revokedAt: "2026-11-20T12:00:00+05:30", revokeReason: "Family asked to stop sharing with the school (fictional)" }),
];
export const adminProfile: ClientProfileData = { ...profile, practice: adminPractice, permissions: { ...profile.permissions, viewAudit: true } };

export const members: Clinician[] = [...clinicians, { id: id(11), name: "Nusrat Admin" }];
const event = (n: number, fields: Partial<AuditEvent>): AuditEvent => ({
  id: 5000 - n, occurredAt: at("10:40"), actorId: id(10), actorName: "Dr. Mehr Example", actorRoles: ["clinician"], action: "read", entityType: "notes",
  entityId: id(400), clientId: id(200), clientCode: "C-0001", reason: null, changedFields: [], ip: "10.0.0.1", ...fields,
});
export const auditEvents: AuditEvent[] = [
  event(1, { occurredAt: at("10:45"), actorId: id(11), actorName: "Nusrat Admin", actorRoles: ["clinic_admin"], entityType: "audit_events", entityId: null, clientId: null, clientCode: null }),
  event(2, { occurredAt: at("10:41"), action: "sign", entityType: "notes" }),
  event(3, { action: "update", changedFields: ["content", "updated_at"] }),
  event(4, { occurredAt: at("10:20"), action: "read", entityType: "clients" }),
  event(5, { occurredAt: "2026-12-13T17:05:00+05:30", actorId: id(12), actorName: "Rafiq Placeholder", action: "revoke", entityType: "consents", reason: "Family asked to stop sharing with the school (fictional)", changedFields: ["status", "revoked_at", "revoke_reason"] }),
  event(6, { occurredAt: "2026-12-13T09:00:00+05:30", actorId: id(11), actorName: "Nusrat Admin", actorRoles: ["clinic_admin"], action: "export", entityType: "audit_events", entityId: null, clientId: null, clientCode: null }),
  event(7, { occurredAt: "2026-12-12T15:00:00+05:30", action: "transfer", entityType: "episodes", reason: "Rafiq's caseload is full", changedFields: ["clinician_id"] }),
  event(8, { occurredAt: "2026-12-12T08:58:00+05:30", action: "login", entityType: "auth_session", entityId: null, clientId: null, clientCode: null, ip: null }),
];

// ---------------------------------------------------------------------------
// Step 5: scheduling and booking (fictional)
// ---------------------------------------------------------------------------
const on = (date: string, time: string) => `${date}T${time}:00+05:30`;
const person = (n: number, name: string, code: string, attendance: CalendarParticipant["attendance"] = "expected"): CalendarParticipant => ({
  clientId: id(n), name, code, attendance, episodeId: null,
});
const cal = (n: number, date: string, start: string, end: string, fields: Partial<CalendarSession>): CalendarSession => ({
  id: id(n), startsAt: on(date, start), endsAt: on(date, end), kind: "individual", mode: "in_person", status: "scheduled",
  clinicianId: id(10), clinicianName: "Dr. Mehr Example", seriesId: null, locationName: null, cancelReason: null,
  participants: [person(200, "Asha Fictional", "C-0001")], ...fields,
});

export const calendarSessions: CalendarSession[] = [
  cal(1100, "2026-12-14", "09:30", "10:20", { status: "completed", participants: [person(200, "Asha Fictional", "C-0001", "attended")] }),
  cal(1101, "2026-12-14", "11:00", "11:50", { mode: "video", seriesId: id(1199), participants: [person(201, "Bilal Sample", "C-0002")] }),
  cal(1102, "2026-12-14", "11:00", "11:50", { clinicianId: id(12), clinicianName: "Rafiq Placeholder", participants: [person(204, "Kavya Mock", "C-0005")] }),
  cal(1103, "2026-12-14", "15:30", "16:20", { mode: "phone", participants: [person(202, "Zoya Testcase", "C-0003")] }),
  cal(1104, "2026-12-15", "17:00", "18:30", { kind: "group", participants: [person(201, "Bilal Sample", "C-0002"), person(203, "Imran Demo", "C-0004"), person(205, "Sana Invented", "C-0006")] }),
  cal(1105, "2026-12-16", "10:00", "10:50", { status: "cancelled", cancelReason: "Client unwell (fictional)", participants: [person(203, "Imran Demo", "C-0004", "cancelled")] }),
  cal(1106, "2026-12-17", "09:00", "09:50", { clinicianId: id(12), clinicianName: "Rafiq Placeholder", status: "scheduled", participants: [person(205, "Sana Invented", "C-0006")] }),
  cal(1107, "2026-12-18", "12:00", "12:50", { mode: "video", seriesId: id(1199), participants: [person(201, "Bilal Sample", "C-0002")] }),
  cal(1108, "2026-12-13", "18:00", "18:50", { status: "no_show", participants: [person(204, "Kavya Mock", "C-0005", "no_show")] }),
];
export const calendarTimeOff: TimeOff[] = [{ id: id(1150), clinicianId: id(10), startsAt: on("2026-12-19", "00:00"), endsAt: on("2026-12-21", "00:00"), label: "Leave" }];
export const clientOptions: ClientOption[] = clients.map((c) => ({ id: c.id, name: c.name, code: c.code, clinicianId: c.clinicianId, phone: c.phone }));

export const calendarWeek: CalendarPageData = {
  practice: adminPractice,
  view: "week",
  date: PREVIEW_DAY,
  days: ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"],
  clinicianFilter: "",
  sessions: calendarSessions.filter((s) => s.startsAt >= "2026-12-14"),
  timeOff: calendarTimeOff,
  pendingRequests: 2,
  clinicians,
  clients: clientOptions,
  bookableClinicians: clinicians,
  today: PREVIEW_DAY,
};

export const bookingRequests: BookingRequest[] = [
  { id: id(1200), reference: "BK-7Q4M2X", clinicianId: id(10), clinicianName: "Dr. Mehr Example", startsAt: on("2026-12-16", "11:00"), endsAt: on("2026-12-16", "11:50"), mode: "video", name: "Nida Madeup", phone: "+919000077777", email: "nida@example.test", forWhom: "self", status: "pending", declineReason: null, createdAt: on("2026-12-13", "21:10") },
  { id: id(1201), reference: "BK-3H8KPD", clinicianId: id(12), clinicianName: "Rafiq Placeholder", startsAt: on("2026-12-18", "10:00"), endsAt: on("2026-12-18", "10:50"), mode: "in_person", name: "Parveen Fictional", phone: "+91 90000 00002", email: null, forWhom: "child", status: "pending", declineReason: null, createdAt: on("2026-12-14", "07:40") },
];
export const handledRequests: BookingRequest[] = [
  { ...bookingRequests[0], id: id(1202), reference: "BK-9TZ2RC", name: "Owais Sample", status: "declined", declineReason: "Clinician on leave that day", createdAt: on("2026-12-10", "10:00") },
];

export const waitlist: WaitlistEntry[] = [
  { id: id(1300), clientId: id(204), clientName: "Kavya Mock", clientCode: "C-0005", clinicianId: id(12), clinicianName: "Rafiq Placeholder", preferredDays: [1, 3], preferredTimes: "evening", mode: "video", note: "After 5 pm only (fictional)", status: "waiting", offeredAt: null, createdAt: "2026-11-28T10:00:00+05:30" },
  { id: id(1301), clientId: id(202), clientName: "Zoya Testcase", clientCode: "C-0003", clinicianId: null, clinicianName: null, preferredDays: [], preferredTimes: "any", mode: null, note: null, status: "offered", offeredAt: "2026-12-12T09:00:00+05:30", createdAt: "2026-12-05T10:00:00+05:30" },
];

export const availability: AvailabilityPageData = {
  practice: adminPractice,
  clinician: clinicians[0],
  clinicians,
  canChooseClinician: true,
  rules: [1, 2, 3, 4, 5].flatMap((weekday) => [
    { weekday, start: "09:00", end: "13:00", modes: ["in_person", "video"] as SessionMode[] },
    ...(weekday === 3 ? [] : [{ weekday, start: "15:00", end: "19:00", modes: ["video"] as SessionMode[] }]),
  ]),
  timeOff: calendarTimeOff,
  page: { id: id(1400), clinicianId: id(10), slug: "mehr-example", enabled: true, intro: "Works in Kashmiri, Urdu and English (fictional).", sessionMinutes: 50, bufferMinutes: 10, modes: ["in_person", "video"], minNoticeHours: 12, maxDaysAhead: 30 },
  practicePage: { id: null, clinicianId: null, slug: "", enabled: false, intro: "", sessionMinutes: 50, bufferMinutes: 10, modes: ["in_person"], minNoticeHours: 12, maxDaysAhead: 30 },
  practiceSlug: "chinar-wellness-preview",
};

export const publicPage: PublicBookingPage = {
  practice: { slug: "chinar-wellness-preview", name: "Chinar Wellness Clinic (preview)", city: "Srinagar", type: "clinic", languages: ["en", "ks", "ur"], intro: "Counselling and therapy in Srinagar and online (fictional).", listed: true },
  clinicians: [
    { slug: "mehr-example", name: "Dr. Mehr Example", intro: "Works in Kashmiri, Urdu and English (fictional).", minutes: 50, modes: ["in_person", "video"] },
    { slug: "rafiq-placeholder", name: "Rafiq Placeholder", intro: null, minutes: 60, modes: ["video"] },
  ],
};
export const publicSlots: PublicSlot[] = ["2026-12-15", "2026-12-16", "2026-12-18"].flatMap((date) =>
  ["09:00", "10:00", "12:00", "15:00", "16:00"].map((time) => ({
    startsAt: new Date(on(date, time)).toISOString(),
    endsAt: new Date(new Date(on(date, time)).getTime() + 50 * 60000).toISOString(),
    modes: (time >= "15:00" ? ["video"] : ["in_person", "video"]) as SessionMode[],
  }))
);

// ---------------------------------------------------------------------------
// Privacy and data requests (DPDP)
// ---------------------------------------------------------------------------
export const restrictedProfile: ClientProfileData = {
  ...profile,
  practice: adminPractice,
  client: {
    ...profile.client, id: id(203), code: "C-0004", firstName: "Imran", lastName: "Demo", dateOfBirth: "1994-08-19", phone: null, email: null, referralSource: null,
    emergencyContactName: null, emergencyContactPhone: null, emergencyContactRelation: null, status: "archived", archivedAt: "2026-12-10T11:00:00+05:30",
    erasureRequestedAt: "2026-12-10T11:00:00+05:30", retainUntil: "2029-11-20",
  },
  guardians: [],
  episodes: [{ id: id(310), status: "closed", startDate: "2026-03-02", endDate: "2026-11-20", clinicianId: id(12), clinicianName: "Rafiq Placeholder", unsignedNotes: 0, canOpen: false }],
  nextSessionAt: null,
  permissions: { edit: false, archive: false, discharge: false, reactivate: false, openEpisode: false, assignClinician: true, manageConsent: false, viewAudit: true, exportData: true, logRequest: true },
};

const request = (n: number, fields: Partial<DataRequest>): DataRequest => ({
  id: id(n), reference: `DR-${String(n - 1100).padStart(4, "0")}`, kind: "access", status: "open", clientId: id(200), clientCode: "C-0001", clientName: "Asha Fictional",
  clientRestricted: false, receivedVia: "phone", receivedOn: "2026-12-09", respondBy: "2027-01-08", requesterName: "Parveen Fictional", requesterRelation: "guardian",
  contact: null, summary: "Asked for a copy of her daughter's records (fictional).", outcome: null, closedAt: null, closedByName: null, recordedByName: "Nusrat Admin",
  createdAt: "2026-12-09T12:00:00+05:30", ...fields,
});
export const dataRequests: DataRequest[] = [
  request(1101, { kind: "correction", clientId: id(201), clientCode: "C-0002", clientName: "Bilal Sample", requesterName: "Bilal Sample", requesterRelation: "self", receivedOn: "2026-11-10", respondBy: "2026-12-10", summary: "Phone number on file is out of date (fictional)." }),
  request(1102, {}),
  request(1103, { kind: "erasure", clientId: id(204), clientCode: "C-0005", clientName: "Kavya Mock", requesterName: "Kavya Mock", requesterRelation: "self", receivedVia: "email", contact: "kavya@example.test", summary: "Wants her data erased after moving away (fictional)." }),
  request(1104, { kind: "grievance", clientId: null, clientCode: null, clientName: null, requesterName: "A. Visitor", requesterRelation: "other", receivedVia: "in_person", summary: "Unhappy that reception asked for their phone number twice (fictional)." }),
];
export const closedRequests: DataRequest[] = [
  request(1100, { status: "completed", kind: "erasure", clientId: id(203), clientCode: "C-0004", clientName: "Imran Demo", clientRestricted: true, requesterName: "Imran Demo", requesterRelation: "self", receivedOn: "2026-12-05", respondBy: "2027-01-04", summary: "Asked for his data to be erased (fictional).", outcome: "Contact details removed and the record restricted. Clinical records are kept until 20 Nov 2029 under the practice's retention period, then erased.", closedAt: "2026-12-10T11:00:00+05:30", closedByName: "Nusrat Admin" }),
];

export const dataRequestsPage: DataRequestsPageData = {
  practice: adminPractice,
  requests: dataRequests,
  holds: [
    { clientId: id(203), clientCode: "C-0004", erasureRequestedAt: "2026-12-10T11:00:00+05:30", retainUntil: "2029-11-20", due: false },
    { clientId: id(205), clientCode: "C-0006", erasureRequestedAt: "2023-02-01T11:00:00+05:30", retainUntil: "2026-12-01", due: true },
  ],
  clients: clientOptions,
  filter: "open",
  client: null,
  canAdmin: true,
  missingContact: false,
};

export const privacySettings: PrivacySettings = {
  practiceSlug: "chinar-wellness",
  practiceName: "Chinar Wellness Clinic",
  legalName: "Chinar Wellness Private Limited (fictional)",
  city: "Srinagar",
  officer: "Nusrat Admin",
  email: "privacy@chinar.example",
  phone: "+911940000000",
  retentionYears: 3,
  bookingLive: true,
};
