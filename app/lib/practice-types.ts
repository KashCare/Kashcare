/**
 * Shapes of practice data as the screens use them (camelCase). Server code in
 * app/lib/server/practice-data.ts maps database rows into these.
 */
import type { Role, TenantType } from "./permissions";

export type ClientStatus = "active" | "archived" | "discharged";
export type EpisodeStatus = "open" | "on_hold" | "closed";
export type ConsentType = "therapy" | "data_processing" | "information_sharing" | "telehealth";
export type ConsentStatus = "pending" | "granted" | "revoked";
export type NoteTemplate = "soap" | "dap" | "free_form" | "intake" | "closure";
export type NoteStatus = "draft" | "signed";
export type SessionMode = "in_person" | "video" | "phone";
export type SessionStatus = "scheduled" | "completed" | "cancelled" | "no_show" | "rescheduled";

export type PracticeContext = {
  tenantId: string;
  tenantName: string;
  tenantType: TenantType;
  roles: Role[];
  userId: string;
};

export type Clinician = { id: string; name: string };

export type ClientListItem = {
  id: string;
  code: string;
  name: string;
  status: ClientStatus;
  clinicianId: string | null;
  clinicianName: string | null;
  phone: string | null;
  language: string | null;
  nextSessionAt: string | null;
  lastSessionAt: string | null;
  therapyConsent: ConsentStatus | null;
};

export type ClientDetails = {
  id: string;
  code: string;
  firstName: string;
  lastName: string | null;
  preferredName: string | null;
  dateOfBirth: string | null;
  gender: string | null;
  phone: string | null;
  email: string | null;
  preferredLanguage: string | null;
  referralSource: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  emergencyContactRelation: string | null;
  status: ClientStatus;
  primaryClinicianId: string | null;
  archivedAt: string | null;
  dischargedAt: string | null;
  createdAt: string;
  /** Set once an erasure request has been applied: contact details are gone and the record is read-only. */
  erasureRequestedAt: string | null;
  retainUntil: string | null;
};

export type GuardianLink = {
  linkId: string;
  guardianId: string;
  name: string;
  relationship: string;
  phone: string | null;
  email: string | null;
  hasLegalAuthority: boolean;
};

export type ConsentSummary = Record<ConsentType, ConsentStatus | null>;
export type ConsentMethod = "in_person_signature" | "electronic" | "verbal_recorded";

export type ConsentRecord = {
  id: string;
  type: ConsentType;
  status: ConsentStatus;
  method: ConsentMethod | null;
  givenBy: "client" | "guardian";
  guardianId: string | null;
  guardianName: string | null;
  templateVersion: string | null;
  language: "en" | "hi";
  grantedAt: string | null;
  revokedAt: string | null;
  revokeReason: string | null;
  recordedByName: string | null;
  createdAt: string;
};

export type AuditAction = "create" | "read" | "update" | "delete" | "export" | "login" | "sign" | "revoke" | "transfer";
export type AuditEvent = {
  id: number;
  occurredAt: string;
  actorId: string | null;
  actorName: string | null;
  actorRoles: string[];
  action: AuditAction;
  entityType: string;
  entityId: string | null;
  clientId: string | null;
  clientCode: string | null;
  reason: string | null;
  changedFields: string[];
  ip: string | null;
};
export type AuditFilters = { from: string; to: string; actor: string; action: AuditAction | ""; entity: string; client: string; before: number | null };

export type EpisodeSummary = {
  id: string;
  status: EpisodeStatus;
  startDate: string;
  endDate: string | null;
  clinicianId: string;
  clinicianName: string | null;
  unsignedNotes: number;
  canOpen: boolean;
};

export type ClientProfileData = {
  practice: PracticeContext;
  client: ClientDetails;
  clinicianName: string | null;
  guardians: GuardianLink[];
  consents: ConsentSummary;
  consentHistory: ConsentRecord[];
  episodes: EpisodeSummary[];
  nextSessionAt: string | null;
  clinicians: Clinician[];
  permissions: {
    edit: boolean;
    archive: boolean;
    discharge: boolean;
    reactivate: boolean;
    openEpisode: boolean;
    assignClinician: boolean;
    manageConsent: boolean;
    viewAudit: boolean;
    exportData: boolean;
    logRequest: boolean;
  };
};

export type RiskLevel = "not_assessed" | "low" | "moderate" | "high";

export type IntakeContent = {
  presentingConcerns: string;
  onset: string;
  psychiatricHistory: string;
  medicalHistory: string;
  familyHistory: string;
  socialHistory: string;
  risk: {
    suicidalThoughts: "none" | "passive" | "active" | "not_asked";
    planOrIntent: "no" | "yes" | "not_asked";
    pastAttempts: "no" | "yes" | "unknown";
    selfHarm: "none" | "past" | "current" | "not_asked";
    riskToOthers: "no" | "yes" | "not_asked";
    safeguardingConcern: "no" | "yes";
    clinicianJudgement: RiskLevel;
    safetyPlanDiscussed: "no" | "yes" | "not_applicable";
    notes: string;
  };
};

export type NoteSummary = {
  id: string;
  template: NoteTemplate;
  status: NoteStatus;
  authorId: string;
  authorName: string | null;
  sessionId: string | null;
  sessionStartsAt: string | null;
  amendsNoteId: string | null;
  createdAt: string;
  updatedAt: string;
  signedAt: string | null;
};

/** Session note content by template. goalIds: plan goals the note addresses. */
export type SoapContent = { subjective: string; objective: string; assessment: string; plan: string; goalIds: string[] };
export type DapContent = { data: string; assessment: string; plan: string; goalIds: string[] };
export type FreeFormContent = { text: string; goalIds: string[] };
export type SessionNoteTemplate = "soap" | "dap" | "free_form";
export type NoteContent = SoapContent | DapContent | FreeFormContent;

export type SessionOption = {
  sessionId: string;
  startsAt: string;
  endsAt: string;
  mode: SessionMode;
  status: SessionStatus;
  clinicianName: string | null;
  noteId: string | null;
};

export type GoalStatus = "active" | "achieved" | "revised" | "discontinued";
export type TreatmentGoal = {
  id: string;
  description: string;
  interventions: string | null;
  targetDate: string | null;
  status: GoalStatus;
  progress: number;
  updatedAt: string;
  linkedNotes: number;
};
export type TreatmentPlan = {
  id: string;
  status: "active" | "archived";
  reviewDate: string | null;
  createdAt: string;
  updatedAt: string;
  goals: TreatmentGoal[];
};

export type AssessmentDefinition = {
  id: string;
  code: string;
  name: string;
  stem: string | null;
  items: { id: string; text: string }[];
  options: { value: number; label: string }[];
  itemMax: number;
  maxScore: number;
};
export type AssessmentResult = {
  id: string;
  assessmentId: string;
  code: string;
  name: string;
  totalScore: number;
  maxScore: number;
  severityBand: string | null;
  answers: number[];
  administeredAt: string;
  administeredBy: string | null;
  administeredByName: string | null;
};

export type EpisodeTab = "overview" | "notes" | "plan" | "assessments";

export type NoteDetail = {
  id: string;
  template: NoteTemplate;
  status: NoteStatus;
  content: Record<string, unknown>;
  authorId: string;
  authorName: string | null;
  sessionId: string | null;
  amendsNoteId: string | null;
  createdAt: string;
  updatedAt: string;
  signedAt: string | null;
};

export type NotePageData = {
  practice: PracticeContext;
  clientName: string;
  clientCode: string;
  episode: { id: string; clientId: string; status: EpisodeStatus; startDate: string };
  /** Null for a new, unsaved note. */
  note: NoteDetail | null;
  /** For a new note: what it will be. */
  draft: { template: SessionNoteTemplate; sessionId: string | null; amendsNoteId: string | null };
  /** The note being amended, when this note is (or will be) an amendment. */
  parent: NoteDetail | null;
  amendments: NoteDetail[];
  sessionOptions: SessionOption[];
  goals: TreatmentGoal[];
  canWrite: boolean;
  /** A signed, primary note that this clinician may add an amendment to. */
  canAmend: boolean;
};

export type Assignment = {
  id: string;
  clinicianId: string;
  clinicianName: string | null;
  from: string;
  to: string | null;
  reason: string | null;
};

export type EpisodeDetail = {
  id: string;
  clientId: string;
  status: EpisodeStatus;
  startDate: string;
  endDate: string | null;
  presentingConcern: string | null;
  dischargeSummary: string | null;
  clinicianId: string;
};

export type EpisodePageData = {
  practice: PracticeContext;
  clientName: string;
  clientCode: string;
  clientStatus: ClientStatus;
  episode: EpisodeDetail;
  clinicianName: string | null;
  tab: EpisodeTab;
  /** Loaded on the overview tab only (reading it is logged). */
  intake: { id: string; status: NoteStatus; content: IntakeContent; signedAt: string | null; isMine: boolean } | null;
  hasIntake: boolean;
  notes: NoteSummary[];
  /** Loaded on the notes tab only: sessions a new note could belong to. */
  sessionOptions: SessionOption[] | null;
  /** Loaded on the plan tab only. */
  plan: TreatmentPlan | null;
  /** Loaded on the assessments tab only. */
  assessments: { results: AssessmentResult[]; definitions: AssessmentDefinition[] } | null;
  assignments: Assignment[];
  consents: ConsentSummary;
  clinicians: Clinician[];
  canTransfer: boolean;
};

export type TodaySession = {
  sessionId: string;
  startsAt: string;
  endsAt: string;
  mode: SessionMode;
  status: SessionStatus;
  clinicianId: string;
  clinicianName: string | null;
  clientId: string;
  clientName: string;
  episodeId: string | null;
  noteStatus: "draft" | "signed" | null;
};

export type NoteQueueItem = {
  noteId: string | null;
  sessionId: string | null;
  sessionAt: string | null;
  clientId: string;
  clientName: string;
  episodeId: string | null;
  state: "draft" | "missing";
  overdue: boolean;
};

export type BacklogRow = { clinicianId: string; clinicianName: string | null; unsigned: number; overdue: number; missing: number };
export type ConsentGap = { clientId: string; clientName: string; missing: ConsentType[] };
export type FollowUp = { clientId: string; clientName: string; clinicianName: string | null; lastSessionAt: string | null };
export type OverdueInvoice = { invoiceId: string; number: string; clientId: string; clientName: string; totalPaise: number; paidPaise: number; dueOn: string; daysOverdue: number };

export type TodayData = {
  practice: PracticeContext;
  userName: string | null;
  day: string;
  sessions: TodaySession[];
  noteQueue: NoteQueueItem[] | null;
  backlog: BacklogRow[] | null;
  consentGaps: ConsentGap[];
  followUps: FollowUp[];
  overdueInvoices: OverdueInvoice[] | null;
};

export const CONSENT_LABELS: Record<ConsentType, string> = {
  therapy: "Therapy",
  data_processing: "Data processing",
  information_sharing: "Information sharing",
  telehealth: "Telehealth",
};

export const CLIENT_STATUS_LABELS: Record<ClientStatus, string> = {
  active: "Active",
  archived: "Archived",
  discharged: "Discharged",
};

export const EPISODE_STATUS_LABELS: Record<EpisodeStatus, string> = {
  open: "Open",
  on_hold: "On hold",
  closed: "Closed",
};

export const NOTE_TEMPLATE_LABELS: Record<NoteTemplate, string> = {
  soap: "SOAP note",
  dap: "DAP note",
  free_form: "Progress note",
  intake: "Intake",
  closure: "Closure note",
};

export const GOAL_STATUS_LABELS: Record<GoalStatus, string> = {
  active: "Active",
  achieved: "Achieved",
  revised: "Revised",
  discontinued: "Discontinued",
};

export const CONSENT_METHOD_LABELS: Record<ConsentMethod, string> = {
  in_person_signature: "Signed in person",
  electronic: "Agreed electronically",
  verbal_recorded: "Verbal, recorded by clinician",
};

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  create: "Created",
  read: "Viewed",
  update: "Changed",
  delete: "Deleted",
  export: "Exported",
  login: "Signed in",
  sign: "Signed",
  revoke: "Revoked",
  transfer: "Transferred",
};

/** Plain names for the record types in the audit trail. */
export const AUDIT_ENTITY_LABELS: Record<string, string> = {
  tenants: "Practice",
  tenant_memberships: "Team membership",
  invitations: "Invitation",
  profiles: "Profile",
  locations: "Location",
  clients: "Client record",
  guardians: "Guardian",
  client_guardians: "Guardian link",
  episodes: "Episode",
  episode_assignments: "Clinician assignment",
  sessions: "Session",
  session_participants: "Session attendee",
  notes: "Note",
  treatment_plans: "Treatment plan",
  treatment_goals: "Treatment goal",
  note_goal_links: "Note–goal link",
  assessments: "Assessment scale",
  assessment_results: "Assessment result",
  documents: "Document",
  consents: "Consent",
  invoices: "Invoice",
  invoice_items: "Invoice line",
  payments: "Payment",
  audit_events: "Audit log",
  auth_session: "Sign-in",
  availability_rules: "Working hours",
  time_off: "Time off",
  booking_pages: "Booking page",
  booking_requests: "Booking request",
  waitlist_entries: "Waitlist entry",
  data_requests: "Data request",
};

// ---------------------------------------------------------------------------
// Scheduling (Step 5)
// ---------------------------------------------------------------------------
export type SessionKind = "individual" | "group";
export type AttendanceStatus = "expected" | "attended" | "no_show" | "cancelled";
export type CalendarView = "day" | "week" | "team";

export type CalendarParticipant = { clientId: string; name: string; code: string; attendance: AttendanceStatus; episodeId: string | null };
export type CalendarSession = {
  id: string;
  startsAt: string;
  endsAt: string;
  kind: SessionKind;
  mode: SessionMode;
  status: SessionStatus;
  clinicianId: string;
  clinicianName: string | null;
  seriesId: string | null;
  locationName: string | null;
  cancelReason: string | null;
  participants: CalendarParticipant[];
};
export type TimeOff = { id: string; clinicianId: string; startsAt: string; endsAt: string; label: string | null };
export type BookingRequestStatus = "pending" | "confirmed" | "declined" | "cancelled";
export type BookingRequest = {
  id: string;
  reference: string;
  clinicianId: string;
  clinicianName: string | null;
  startsAt: string;
  endsAt: string;
  mode: SessionMode;
  name: string;
  phone: string;
  email: string | null;
  forWhom: "self" | "child" | "other";
  status: BookingRequestStatus;
  declineReason: string | null;
  createdAt: string;
};
export type ClientOption = { id: string; name: string; code: string; clinicianId: string | null; phone: string | null };

export type CalendarPageData = {
  practice: PracticeContext;
  view: CalendarView;
  date: string;
  days: string[];
  clinicianFilter: string;
  sessions: CalendarSession[];
  timeOff: TimeOff[];
  pendingRequests: number;
  clinicians: Clinician[];
  clients: ClientOption[];
  /** Clinicians the signed-in user may book for (front office: all; a clinician: themselves). */
  bookableClinicians: Clinician[];
  today: string;
};

export type AvailabilityRule = { weekday: number; start: string; end: string; modes: SessionMode[] };
export type BookingPageSettings = {
  id: string | null;
  clinicianId: string | null;
  slug: string;
  enabled: boolean;
  intro: string;
  sessionMinutes: number;
  bufferMinutes: number;
  modes: SessionMode[];
  minNoticeHours: number;
  maxDaysAhead: number;
};
export type AvailabilityPageData = {
  practice: PracticeContext;
  clinician: Clinician;
  clinicians: Clinician[];
  canChooseClinician: boolean;
  rules: AvailabilityRule[];
  timeOff: TimeOff[];
  page: BookingPageSettings;
  practicePage: BookingPageSettings | null;
  practiceSlug: string;
};

export type WaitlistStatus = "waiting" | "offered" | "booked" | "removed";
export type WaitlistEntry = {
  id: string;
  clientId: string;
  clientName: string;
  clientCode: string;
  clinicianId: string | null;
  clinicianName: string | null;
  preferredDays: number[];
  preferredTimes: "any" | "morning" | "afternoon" | "evening";
  mode: SessionMode | null;
  note: string | null;
  status: WaitlistStatus;
  offeredAt: string | null;
  createdAt: string;
};

export const SESSION_MODE_LABELS: Record<SessionMode, string> = { in_person: "In person", video: "Video", phone: "Phone" };
export const SESSION_STATUS_LABELS: Record<SessionStatus, string> = {
  scheduled: "Scheduled",
  completed: "Completed",
  cancelled: "Cancelled",
  no_show: "No-show",
  rescheduled: "Rescheduled",
};
export const WEEKDAY_LABELS = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export const TIME_OF_DAY_LABELS = { any: "Any time", morning: "Mornings", afternoon: "Afternoons", evening: "Evenings" } as const;

// ---------------------------------------------------------------------------
// Data rights (DPDP)
// ---------------------------------------------------------------------------
export type DataRequestKind = "access" | "correction" | "erasure" | "grievance";
export type DataRequestStatus = "open" | "completed" | "declined";
export type DataRequestVia = "in_person" | "phone" | "email" | "letter" | "other";
export type RequesterRelation = "self" | "guardian" | "nominee" | "other";

export const DATA_REQUEST_KIND_LABELS: Record<DataRequestKind, string> = {
  access: "Copy of their data",
  correction: "Correction",
  erasure: "Erasure",
  grievance: "Grievance",
};
export const DATA_REQUEST_STATUS_LABELS: Record<DataRequestStatus, string> = { open: "Open", completed: "Completed", declined: "Declined" };
export const DATA_REQUEST_VIA_LABELS: Record<DataRequestVia, string> = {
  in_person: "In person",
  phone: "Phone",
  email: "Email",
  letter: "Letter",
  other: "Other",
};
export const REQUESTER_RELATION_LABELS: Record<RequesterRelation, string> = {
  self: "The client",
  guardian: "Parent or guardian",
  nominee: "Nominee",
  other: "Someone else",
};

export type DataRequest = {
  id: string;
  reference: string;
  kind: DataRequestKind;
  status: DataRequestStatus;
  clientId: string | null;
  clientCode: string | null;
  clientName: string | null;
  clientRestricted: boolean;
  receivedVia: DataRequestVia;
  receivedOn: string;
  respondBy: string;
  requesterName: string;
  requesterRelation: RequesterRelation;
  contact: string | null;
  summary: string;
  outcome: string | null;
  closedAt: string | null;
  closedByName: string | null;
  recordedByName: string | null;
  createdAt: string;
};

export type RetentionHold = { clientId: string; clientCode: string; erasureRequestedAt: string; retainUntil: string; due: boolean };

export type PrivacySettings = {
  practiceSlug: string;
  practiceName: string;
  legalName: string | null;
  city: string | null;
  officer: string | null;
  email: string | null;
  phone: string | null;
  retentionYears: number;
  bookingLive: boolean;
};

export type DataRequestsPageData = {
  practice: PracticeContext;
  requests: DataRequest[];
  holds: RetentionHold[] | null;
  clients: ClientOption[];
  filter: "open" | "closed" | "all";
  client: { id: string; code: string } | null;
  canAdmin: boolean;
  missingContact: boolean;
};
