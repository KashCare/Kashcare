'use client';

// Demo-only persistence in localStorage. Replace with the real data layer (Supabase) later.
import { useCallback, useSyncExternalStore } from "react";
import type { Plan, ScaleId } from "./assessments";
import type { Assignment, Goal, Role, Session, SoapNote, Submission } from "./demo-data";

export type SentAssessment = {
  id: string;
  clientId: string;
  scaleId: ScaleId;
  sentOn: string;
  method: string;
  repeat: string;
};

export type AuditEntry = { id: string; at: string; action: string; detail: string };

type StoreShape = {
  role: Role | null;
  plan: Plan;
  submissions: Submission[];
  sent: SentAssessment[];
  reviewedRisks: string[];
  audit: AuditEntry[];
  bookings: Session[];
  sessionStatus: Record<string, Session["status"]>;
  notes: Record<string, SoapNote>;
  goals: Record<string, Goal[]>;
  paidInvoices: string[];
  assignments: Assignment[];
  timeOff: string[];
};

const STORAGE_KEY = "kashcare_demo_store_v1";
const CHANGE_EVENT = "kashcare-demo-store";

const defaults: StoreShape = {
  role: null,
  plan: "free",
  submissions: [],
  sent: [],
  reviewedRisks: [],
  audit: [],
  bookings: [],
  sessionStatus: {},
  notes: {},
  goals: {},
  paidInvoices: [],
  assignments: [],
  timeOff: [],
};

let cachedRaw: string | null | undefined;
let cachedValue: StoreShape = defaults;

function read(): StoreShape {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (raw === cachedRaw) return cachedValue;
  cachedRaw = raw;
  try {
    cachedValue = raw ? { ...defaults, ...(JSON.parse(raw) as Partial<StoreShape>) } : defaults;
  } catch {
    cachedValue = defaults;
  }
  return cachedValue;
}

function write(update: (current: StoreShape) => StoreShape) {
  const next = update(read());
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useDemoStore<T>(select: (store: StoreShape) => T): T {
  const getSnapshot = useCallback(() => select(read()), [select]);
  const getServerSnapshot = useCallback(() => select(defaults), [select]);
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

// Stable selectors (module-level so snapshots stay referentially stable).
export const selectRole = (store: StoreShape) => store.role;
export const selectPlan = (store: StoreShape) => store.plan;
export const selectSubmissions = (store: StoreShape) => store.submissions;
export const selectSent = (store: StoreShape) => store.sent;
export const selectReviewedRisks = (store: StoreShape) => store.reviewedRisks;
export const selectAudit = (store: StoreShape) => store.audit;
export const selectBookings = (store: StoreShape) => store.bookings;
export const selectSessionStatus = (store: StoreShape) => store.sessionStatus;
export const selectNotes = (store: StoreShape) => store.notes;
export const selectGoals = (store: StoreShape) => store.goals;
export const selectPaidInvoices = (store: StoreShape) => store.paidInvoices;
export const selectAssignments = (store: StoreShape) => store.assignments;
export const selectTimeOff = (store: StoreShape) => store.timeOff;

const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

function logAudit(store: StoreShape, action: string, detail: string): AuditEntry[] {
  return [{ id: newId("a"), at: new Date().toISOString(), action, detail }, ...store.audit].slice(0, 50);
}

export const demoActions = {
  setRole(role: Role) {
    write((store) => ({ ...store, role }));
  },
  setPlan(plan: Plan) {
    write((store) => ({ ...store, plan }));
  },
  addSubmission(submission: Omit<Submission, "id">): string {
    const id = newId("s");
    write((store) => ({
      ...store,
      submissions: [{ ...submission, id }, ...store.submissions],
      sent: store.sent.filter((item) => !(item.clientId === submission.clientId && item.scaleId === submission.scaleId)),
    }));
    return id;
  },
  sendAssessment(entry: Omit<SentAssessment, "id">) {
    write((store) => ({
      ...store,
      sent: [{ ...entry, id: newId("p") }, ...store.sent],
      audit: logAudit(store, "Assessment sent", `${entry.scaleId.toUpperCase()} by ${entry.method}`),
    }));
  },
  markRiskReviewed(submissionId: string) {
    write((store) => ({
      ...store,
      reviewedRisks: [...new Set([...store.reviewedRisks, submissionId])],
      audit: logAudit(store, "Risk flag reviewed", `Submission ${submissionId}`),
    }));
  },
  addBooking(session: Omit<Session, "id">): string {
    const id = newId("b");
    write((store) => ({
      ...store,
      bookings: [...store.bookings, { ...session, id }],
      audit: logAudit(store, "Session booked", `${session.date} ${session.start}`),
    }));
    return id;
  },
  setSessionStatus(sessionId: string, status: Session["status"]) {
    write((store) => ({ ...store, sessionStatus: { ...store.sessionStatus, [sessionId]: status } }));
  },
  saveNote(sessionId: string, note: SoapNote) {
    write((store) => ({
      ...store,
      notes: { ...store.notes, [sessionId]: note },
      audit: note.signed ? logAudit(store, "Note signed", `Session ${sessionId}`) : store.audit,
    }));
  },
  saveGoals(clientId: string, goals: Goal[]) {
    write((store) => ({ ...store, goals: { ...store.goals, [clientId]: goals } }));
  },
  markInvoicePaid(invoiceId: string) {
    write((store) => ({
      ...store,
      paidInvoices: [...new Set([...store.paidInvoices, invoiceId])],
      audit: logAudit(store, "Payment recorded", `Invoice ${invoiceId}`),
    }));
  },
  assignWorksheet(assignment: Omit<Assignment, "id">) {
    write((store) => ({
      ...store,
      assignments: [{ ...assignment, id: newId("w") }, ...store.assignments],
      audit: logAudit(store, "Worksheet assigned", assignment.title),
    }));
  },
  toggleTimeOff(date: string) {
    write((store) => ({
      ...store,
      timeOff: store.timeOff.includes(date) ? store.timeOff.filter((day) => day !== date) : [...store.timeOff, date],
    }));
  },
  recordAudit(action: string, detail: string) {
    write((store) => ({ ...store, audit: logAudit(store, action, detail) }));
  },
};
