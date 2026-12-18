import { assessmentSummarySchema } from "@kashcare/shared";
import type {
  ClientMessagesResponse,
  ContactPreferences,
  ReminderSettings,
  BillingSettings,
  InvoiceDetail,
  InvoiceListResponse,
  CollectionsReport,
  GstSummaryReport,
  OutstandingReport,
  PayInvoice,
  AssessmentDetail,
  AssessmentReportResponse,
  ClientAssessmentLinksResponse,
  LinkForm,
  AssessmentLibraryResponse,
  ClientAssessmentsResponse,
  ClientDetailResponse,
  ClientListResponse,
  ClientResourceSharesResponse,
  MeResponse,
  ResourceLibraryResponse,
  SharedResource,
} from "@kashcare/shared";
import { vi } from "vitest";

import type { AuthAdapter, AuthSession, MfaFactor, SignInResult } from "@/auth/auth";
import { ApiRequestError, type ApiClient } from "@/lib/api";

export const SESSION: AuthSession = {
  accessToken: "header.payload.signature",
  email: "asha.fictional@example.test",
  userId: "8d6f3c1e-2b7a-4c39-9a51-0f4e2d7b6a10",
  aal: "aal1",
  needsMfa: false,
};

export const VALID_CODE = "123456";

type FakeAuthOptions = { signIn?: SignInResult; factors?: MfaFactor[]; mfaOnSignIn?: boolean };

export function fakeAuth(initial: AuthSession | null, options: FakeAuthOptions = {}) {
  let session = initial;
  let factors: MfaFactor[] = options.factors ?? [];
  const listeners = new Set<(s: AuthSession | null) => void>();
  const emit = () => listeners.forEach((listener) => listener(session));
  const result = options.signIn ?? { ok: true };

  const adapter = {
    getSession: vi.fn(async () => session),
    onChange: vi.fn((listener: (s: AuthSession | null) => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    }),
    signIn: vi.fn(async () => {
      if (result.ok) {
        session = { ...SESSION, needsMfa: options.mfaOnSignIn ?? false };
        emit();
      }
      return result;
    }),
    signOut: vi.fn(async () => {
      session = null;
      emit();
    }),
    mfa: {
      listFactors: vi.fn(async () => factors),
      verify: vi.fn(async (code: string) => {
        if (code !== VALID_CODE) return { ok: false as const, reason: "invalid_code" as const };
        session = session && { ...session, aal: "aal2", needsMfa: false };
        emit();
        return { ok: true as const };
      }),
      enroll: vi.fn(async () => {
        factors = [{ id: "factor-new", name: "Authenticator app", status: "unverified", createdAt: "2026-12-17T05:00:00Z" }];
        return { factorId: "factor-new", qrCode: "data:image/svg+xml;utf-8,<svg xmlns='http://www.w3.org/2000/svg'/>", secret: "FICTIONALSECRET234" };
      }),
      confirm: vi.fn(async (factorId: string, code: string) => {
        if (code !== VALID_CODE) return { ok: false as const, reason: "invalid_code" as const };
        factors = factors.map((f) => (f.id === factorId ? { ...f, status: "verified" as const } : f));
        return { ok: true as const };
      }),
      remove: vi.fn(async (factorId: string) => {
        factors = factors.filter((f) => f.id !== factorId);
        return { ok: true };
      }),
    },
  } satisfies AuthAdapter;
  return adapter;
}

export const CLINIC = {
  practiceId: "1c2b3a4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  practiceName: "Fictional Valley Clinic",
  practiceType: "clinic" as const,
  isDemo: false,
  roles: ["clinician" as const],
};
export const CAMPUS = {
  practiceId: "2d3c4b5a-6f7e-4b8c-9d0e-1f2a3b4c5d6e",
  practiceName: "Fictional Campus Wellbeing",
  practiceType: "campus" as const,
  isDemo: true,
  roles: ["campus_coordinator" as const],
};

export const meWith = (...memberships: MeResponse["memberships"]): MeResponse => ({
  user: { id: SESSION.userId, email: SESSION.email, aal: "aal1" },
  mfaRequired: false,
  memberships,
});
export const ME = meWith(CLINIC, CAMPUS);

export const CLIENTS: ClientListResponse = {
  clients: [
    {
      id: "3e4d5c6b-7a8f-4c9d-8e1f-2a3b4c5d6e7f",
      code: "KC-0001",
      name: "Fictional Meera",
      status: "active",
      clinicianId: null,
      clinicianName: "Dr Fictional Rao",
      nextSessionAt: "2026-12-18T05:30:00Z",
      lastSessionAt: "2026-12-11T05:30:00Z",
      therapyConsent: "granted",
    },
    {
      id: "4f5e6d7c-8b9a-4d0e-9f2a-3b4c5d6e7f80",
      code: "KC-0002",
      name: "Fictional Kabir",
      status: "active",
      clinicianId: null,
      clinicianName: null,
      nextSessionAt: null,
      lastSessionAt: null,
      therapyConsent: null,
    },
  ],
};

// ---------------------------------------------------------------------------
// Assessments (fictional people; scale content as stored in the database)
// ---------------------------------------------------------------------------
export const PHQ9_ID = "00000000-0000-4000-8000-000000000009";
export const RSES_ID = "00000000-0000-4000-8000-000000000010";
export const CLIENT_ID = CLIENTS.clients[0].id;
export const EPISODE_ID = "5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d";
const base = `v1/practices/${CLINIC.practiceId}`;
export const paths = {
  library: `${base}/assessments`,
  phq9: `${base}/assessments/${PHQ9_ID}`,
  rses: `${base}/assessments/${RSES_ID}`,
  client: `${base}/clients/${CLIENT_ID}`,
  results: `${base}/clients/${CLIENT_ID}/assessment-results`,
  links: `${base}/clients/${CLIENT_ID}/assessment-links`,
  report: `${base}/clients/${CLIENT_ID}/assessment-report`,
  billingSettings: `${base}/billing-settings`,
  invoices: `${base}/invoices`,
  unbilled: `${base}/clients/${CLIENT_ID}/unbilled-sessions`,
  resources: `${base}/resources`,
  shares: `${base}/clients/${CLIENT_ID}/resource-shares`,
  preferences: `${base}/clients/${CLIENT_ID}/contact-preferences`,
  messages: `${base}/clients/${CLIENT_ID}/messages`,
  reminders: `${base}/reminder-settings`,
  open: "v1/public/assessment-links/open",
  submit: "v1/public/assessment-links/submit",
};

const summary = {
  version: 1,
  builtIn: true,
  licenceReviewed: false,
  description: null,
};

export const PHQ9: AssessmentDetail = {
  ...summary,
  id: PHQ9_ID,
  code: "phq9",
  name: "Patient Health Questionnaire-9",
  shortName: "PHQ-9",
  measures: "Depression symptoms",
  itemCount: 9,
  minScore: 0,
  maxScore: 27,
  hasBands: true,
  sourceCitation: "Kroenke K, Spitzer RL, Williams JBW. J Gen Intern Med. 2001;16(9):606-613.",
  sourceUrl: "https://www.phqscreeners.com/",
  licenceNote: "Publisher terms. Needs legal review.",
  stem: "Over the last 2 weeks, how often have you been bothered by any of the following problems?",
  items: Array.from({ length: 9 }, (_, i) => ({ id: `q${i + 1}`, text: i === 8 ? "Thoughts that you would be better off dead or of hurting yourself in some way" : `PHQ item ${i + 1}` })),
  options: [
    { value: 0, label: "Not at all" },
    { value: 1, label: "Several days" },
    { value: 2, label: "More than half the days" },
    { value: 3, label: "Nearly every day" },
  ],
  reverseItems: [],
  bands: [
    { min: 0, max: 4, label: "Minimal" },
    { min: 5, max: 9, label: "Mild" },
    { min: 10, max: 14, label: "Moderate" },
    { min: 15, max: 19, label: "Moderately severe" },
    { min: 20, max: 27, label: "Severe" },
  ],
  flagItems: [{ item: 9, atLeast: 1 }],
};

export const RSES: AssessmentDetail = {
  ...summary,
  id: RSES_ID,
  code: "rses",
  name: "Rosenberg Self-Esteem Scale",
  shortName: "Rosenberg",
  measures: "Self-esteem",
  itemCount: 10,
  minScore: 0,
  maxScore: 30,
  hasBands: false,
  sourceCitation: "Rosenberg M. Society and the Adolescent Self-Image. 1965.",
  sourceUrl: "https://socy.umd.edu/about-us/using-rosenberg-self-esteem-scale",
  licenceNote: "No terms stated. Needs legal review.",
  stem: "Below is a list of statements dealing with your general feelings about yourself.",
  items: Array.from({ length: 10 }, (_, i) => ({ id: `q${i + 1}`, text: `Rosenberg item ${i + 1}` })),
  options: [
    { value: 3, label: "Strongly agree" },
    { value: 2, label: "Agree" },
    { value: 1, label: "Disagree" },
    { value: 0, label: "Strongly disagree" },
  ],
  reverseItems: [3, 5, 8, 9, 10],
  bands: [],
  flagItems: [],
};

const summaryOf = (detail: AssessmentDetail) => assessmentSummarySchema.parse(detail);
export const LIBRARY: AssessmentLibraryResponse = { assessments: [summaryOf(PHQ9), summaryOf(RSES)] };

export const CLIENT_DETAIL: ClientDetailResponse = {
  client: { id: CLIENT_ID, code: "KC-0001", name: "Fictional Meera", status: "active", clinicianName: "Dr Fictional Rao" },
  episodes: [{ id: EPISODE_ID, status: "open", startDate: "2026-11-02", endDate: null, clinicianName: "Dr Fictional Rao", canOpen: true }],
};

export const RESULTS: ClientAssessmentsResponse = {
  results: [
    {
      id: "6b7c8d9e-0f1a-4b2c-9d3e-4f5a6b7c8d9e",
      assessmentId: PHQ9_ID,
      code: "phq9",
      name: PHQ9.name,
      shortName: "PHQ-9",
      totalScore: 11,
      minScore: 0,
      maxScore: 27,
      severityBand: "Moderate",
      answers: [1, 1, 2, 1, 1, 1, 1, 1, 2],
      flaggedItems: [9],
      administeredAt: "2026-12-10T05:30:00Z",
      administeredById: SESSION.userId,
      administeredByName: "Dr Fictional Rao",
      episodeId: EPISODE_ID,
      sessionId: null,
      viaLink: false,
    },
    {
      id: "7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f",
      assessmentId: RSES_ID,
      code: "rses",
      name: RSES.name,
      shortName: "Rosenberg",
      totalScore: 18,
      minScore: 0,
      maxScore: 30,
      severityBand: null,
      answers: [2, 2, 1, 2, 1, 2, 2, 1, 1, 1],
      flaggedItems: [],
      administeredAt: "2026-12-03T05:30:00Z",
      administeredById: "9e0f1a2b-3c4d-4e5f-8a6b-7c8d9e0f1a2b",
      administeredByName: "Dr Fictional Iyer",
      episodeId: EPISODE_ID,
      sessionId: null,
      viaLink: true,
    },
  ],
};

export const LINK_ID = "8d9e0f1a-2b3c-4d4e-9f5a-6b7c8d9e0f1a";
export const LINKS: ClientAssessmentLinksResponse = {
  links: [
    {
      id: LINK_ID,
      assessmentId: PHQ9_ID,
      shortName: "PHQ-9",
      episodeId: EPISODE_ID,
      status: "waiting",
      createdAt: "2026-12-16T05:30:00Z",
      expiresAt: "2026-12-23T05:30:00Z",
      completedAt: null,
      createdByName: "Dr Fictional Rao",
      resultId: null,
    },
    {
      id: "9e0f1a2b-3c4d-4e5f-8a6b-7c8d9e0f1a2c",
      assessmentId: RSES_ID,
      shortName: "Rosenberg",
      episodeId: EPISODE_ID,
      status: "completed",
      createdAt: "2026-12-01T05:30:00Z",
      expiresAt: "2026-12-08T05:30:00Z",
      completedAt: "2026-12-03T05:30:00Z",
      createdByName: "Dr Fictional Iyer",
      resultId: "7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f",
    },
  ],
};

/** A link's secret: 64 hex characters (fictional). */
export const LINK_TOKEN = "ab".repeat(32);

export const LINK_FORM: LinkForm = {
  practiceName: CLINIC.practiceName,
  shortName: RSES.shortName,
  name: RSES.name,
  stem: RSES.stem,
  items: RSES.items,
  options: RSES.options,
  expiresAt: "2026-12-23T05:30:00Z",
};

export const REPORT: AssessmentReportResponse = {
  practiceName: CLINIC.practiceName,
  generatedAt: "2026-12-17T06:00:00Z",
  client: CLIENT_DETAIL.client,
  results: RESULTS.results,
};

// ---------------------------------------------------------------------------
// Billing (fictional amounts, in paise)
// ---------------------------------------------------------------------------
export const SESSION_ID = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5e";
export const INVOICE_ID = "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6f";
export const PAYMENT_ID = "3c4d5e6f-7a8b-4c9d-8e0f-2a3b4c5d6e70";

export const BILLING_SETTINGS: BillingSettings = {
  practiceName: CLINIC.practiceName,
  legalName: "Fictional Valley Clinic LLP",
  billingAddress: "1 Fictional Road, Bengaluru",
  gstin: null,
  stateCode: "29",
  sacCode: null,
  gstEnabled: false,
  invoiceDueDays: 7,
  defaultFeePaise: 150000,
};

export const UNBILLED = {
  sessions: [
    {
      sessionId: SESSION_ID,
      startsAt: "2026-12-10T05:30:00Z",
      kind: "individual" as const,
      status: "completed" as const,
      clinicianName: "Dr Fictional Rao",
      feePaise: 200000,
      description: "Individual session, 10 Dec 2026",
    },
  ],
};

export const DRAFT: InvoiceDetail = {
  id: INVOICE_ID,
  number: null,
  status: "draft",
  clientId: CLIENT_ID,
  billToName: "Fictional Meera",
  billToCode: "KC-0001",
  issuedOn: null,
  dueOn: null,
  subtotalPaise: 200000,
  cgstPaise: 0,
  sgstPaise: 0,
  igstPaise: 0,
  totalPaise: 200000,
  paidPaise: 0,
  gstRateBp: 0,
  placeOfSupply: null,
  sacCode: null,
  notes: null,
  sellerName: "Fictional Valley Clinic LLP",
  sellerAddress: "1 Fictional Road, Bengaluru",
  sellerGstin: null,
  sellerStateCode: "29",
  voidedAt: null,
  voidReason: null,
  replacesInvoiceId: null,
  replacesNumber: null,
  replacedById: null,
  lines: [{ id: "4d5e6f7a-8b9c-4d0e-9f1a-3b4c5d6e7f81", sessionId: SESSION_ID, description: "Individual session, 10 Dec 2026", amountPaise: 200000, waived: false }],
  payments: [],
  paymentLink: null,
};

export const ISSUED: InvoiceDetail = {
  ...DRAFT,
  number: "INV/26-27/00001",
  status: "partially_paid",
  issuedOn: "2026-12-11",
  dueOn: "2026-12-18",
  paidPaise: 50000,
  payments: [
    {
      id: PAYMENT_ID,
      amountPaise: 50000,
      method: "upi",
      reference: "FICTIONAL-UTR",
      receivedAt: "2026-12-12T06:30:00Z",
      recordedByName: "Fictional Desk",
      reversedAt: null,
      reverseReason: null,
      online: false,
      refunds: [],
    },
  ],
};

export const PAY_TOKEN = "cd".repeat(32);
export const PAY_LINK_ID = "6f7a8b9c-0d1e-4f2a-8b3c-4d5e6f7a8b9c";
export const ONLINE_PAYMENT_ID = "7a8b9c0d-1e2f-4a3b-9c4d-5e6f7a8b9c0d";

/** The same invoice as a client sees it from a payment link: no client name. */
export const PAY_INVOICE: PayInvoice = {
  practiceName: "Fictional Valley Clinic",
  sellerName: "Fictional Valley Clinic LLP",
  sellerAddress: "1 Fictional Road, Bengaluru",
  sellerGstin: null,
  number: "INV/26-27/00001",
  issuedOn: "2026-12-11",
  dueOn: "2026-12-18",
  lines: [{ description: "Individual session, 10 Dec 2026", amountPaise: 200000, waived: false }],
  subtotalPaise: 200000,
  cgstPaise: 0,
  sgstPaise: 0,
  igstPaise: 0,
  totalPaise: 200000,
  paidPaise: 50000,
  balancePaise: 150000,
  expiresAt: "2026-12-24T10:00:00Z",
  onlinePayments: true,
};

/** Paid online in full, then ₹500 refunded through the gateway. */
export const PAID_ONLINE: InvoiceDetail = {
  ...ISSUED,
  status: "partially_paid",
  paidPaise: 150000,
  payments: [
    {
      id: ONLINE_PAYMENT_ID,
      amountPaise: 200000,
      method: "card",
      reference: "pay_fictional0001",
      receivedAt: "2026-12-12T06:30:00Z",
      recordedByName: null,
      reversedAt: null,
      reverseReason: null,
      online: true,
      refunds: [
        {
          id: "8b9c0d1e-2f3a-4b4c-8d5e-6f7a8b9c0d1e",
          amountPaise: 50000,
          method: "card",
          status: "succeeded",
          reason: "Fictional goodwill refund",
          refundedAt: "2026-12-13T06:30:00Z",
          createdAt: "2026-12-13T06:30:00Z",
          createdByName: "Fictional Desk",
        },
      ],
    },
  ],
};

export const COLLECTIONS: CollectionsReport = {
  from: "2026-12-01",
  to: "2026-12-17",
  rows: [
    { day: "2026-12-12", method: "upi", receivedPaise: 50000, payments: 1, refundedPaise: 0, refunds: 0 },
    { day: "2026-12-12", method: "card", receivedPaise: 200000, payments: 1, refundedPaise: 0, refunds: 0 },
    { day: "2026-12-13", method: "card", receivedPaise: 0, payments: 0, refundedPaise: 50000, refunds: 1 },
  ],
};

export const OUTSTANDING: OutstandingReport = {
  asOf: "2026-12-17",
  invoices: [
    {
      invoiceId: INVOICE_ID,
      number: "INV/26-27/00001",
      clientId: CLIENT_ID,
      clientName: "Fictional Meera",
      issuedOn: "2026-12-11",
      dueOn: "2026-12-18",
      totalPaise: 200000,
      balancePaise: 150000,
      daysPastDue: -1,
      bucket: "current",
    },
    {
      invoiceId: "9c0d1e2f-3a4b-4c5d-9e6f-7a8b9c0d1e2f",
      number: "INV/26-27/00002",
      clientId: CLIENT_ID,
      clientName: "Fictional Kabir",
      issuedOn: "2026-10-01",
      dueOn: "2026-10-08",
      totalPaise: 120000,
      balancePaise: 120000,
      daysPastDue: 70,
      bucket: "61-90",
    },
  ],
};

export const GST_SUMMARY: GstSummaryReport = {
  from: "2026-04-01",
  to: "2027-03-31",
  months: [
    { month: "2026-11", invoices: 3, taxablePaise: 450000, cgstPaise: 40500, sgstPaise: 40500, igstPaise: 0, totalPaise: 531000 },
    { month: "2026-12", invoices: 2, taxablePaise: 300000, cgstPaise: 0, sgstPaise: 0, igstPaise: 54000, totalPaise: 354000 },
  ],
};

export const INVOICES: InvoiceListResponse = {
  invoices: [
    {
      id: INVOICE_ID,
      number: "INV/26-27/00001",
      status: "partially_paid",
      clientId: CLIENT_ID,
      clientName: "Fictional Meera",
      clientCode: "KC-0001",
      issuedOn: "2026-12-11",
      dueOn: "2026-12-18",
      totalPaise: 200000,
      paidPaise: 50000,
      overdue: false,
    },
  ],
};

// ---------------------------------------------------------------------------
// Resource library (fictional material)
// ---------------------------------------------------------------------------
export const RESOURCE_FILE_ID = "9b0c1d2e-3f4a-4b5c-8d6e-7f8a9b0c1d2e";
export const RESOURCE_LINK_ID = "0c1d2e3f-4a5b-4c6d-9e7f-8a9b0c1d2e3f";
export const RESOURCE_PRIVATE_ID = "1d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a";
export const RESOURCE_ARCHIVED_ID = "2e3f4a5b-6c7d-4e8f-9a0b-1c2d3e4f5a6b";
export const SHARE_ID = "3f4a5b6c-7d8e-4f9a-8b0c-2d3e4f5a6b7c";
export const SHARE_TOKEN = "ef".repeat(32);

const resource = {
  description: null,
  url: null,
  fileName: null,
  mimeType: null,
  sizeBytes: null,
  source: null,
  createdAt: "2026-12-15T05:30:00Z",
  updatedAt: "2026-12-15T05:30:00Z",
  createdByName: "Dr Fictional Rao",
  archivedAt: null,
  fileRemovedAt: null,
  canEdit: true,
  activeShares: 0,
};

export const RESOURCES: ResourceLibraryResponse = {
  resources: [
    {
      ...resource,
      id: RESOURCE_FILE_ID,
      kind: "file",
      title: "Fictional sleep diary",
      description: "A week of sleep and wake times to fill in.",
      fileName: "sleep-diary.pdf",
      mimeType: "application/pdf",
      sizeBytes: 245_760,
      rights: "own_work",
      activeShares: 2,
    },
    {
      ...resource,
      id: RESOURCE_LINK_ID,
      kind: "link",
      title: "Fictional breathing video",
      url: "https://example.test/fictional-breathing",
      rights: "open_licence",
      source: "Example Open Media, CC BY",
      canEdit: false,
    },
    {
      ...resource,
      id: RESOURCE_PRIVATE_ID,
      kind: "link",
      title: "Fictional clinician reference",
      url: "https://example.test/reference",
      rights: "practitioner_only",
    },
    {
      ...resource,
      id: RESOURCE_ARCHIVED_ID,
      kind: "file",
      title: "Fictional old handout",
      fileName: "old.pdf",
      mimeType: "application/pdf",
      sizeBytes: 1024,
      rights: "own_work",
      archivedAt: "2026-12-16T05:30:00Z",
    },
  ],
  allowance: { usedBytes: 246_784, limitBytes: 104_857_600 },
};

export const SHARES: ClientResourceSharesResponse = {
  shares: [
    {
      id: SHARE_ID,
      resourceId: RESOURCE_FILE_ID,
      title: "Fictional sleep diary",
      kind: "file",
      status: "active",
      createdAt: "2026-12-16T05:30:00Z",
      expiresAt: "2027-01-15T05:30:00Z",
      createdByName: "Dr Fictional Rao",
      openCount: 2,
      lastOpenedAt: "2026-12-17T10:00:00Z",
    },
    {
      id: "4a5b6c7d-8e9f-4a0b-9c1d-3e4f5a6b7c8d",
      resourceId: RESOURCE_LINK_ID,
      title: "Fictional breathing video",
      kind: "link",
      status: "cancelled",
      createdAt: "2026-12-10T05:30:00Z",
      expiresAt: "2026-12-17T05:30:00Z",
      createdByName: "Dr Fictional Rao",
      openCount: 0,
      lastOpenedAt: null,
    },
  ],
};

export const SHARED_FILE: SharedResource = {
  practiceName: "Fictional Valley Clinic",
  title: "Fictional sleep diary",
  description: "A week of sleep and wake times to fill in.",
  kind: "file",
  url: null,
  fileName: "sleep-diary.pdf",
  mimeType: "application/pdf",
  sizeBytes: 245_760,
  source: null,
  expiresAt: "2027-01-15T05:30:00Z",
};

// ---------------------------------------------------------------------------
// Messages (fictional)
// ---------------------------------------------------------------------------
export const PREFERENCES: ContactPreferences = {
  whatsapp: true,
  email: false,
  howAgreed: "in_person",
  recordedAt: "2026-12-10T05:30:00Z",
  recordedByName: "Fictional Front Desk",
  phoneHint: "••3210",
  emailHint: "f•••@example.test",
};
export const NO_PREFERENCES: ContactPreferences = {
  whatsapp: false,
  email: false,
  howAgreed: null,
  recordedAt: null,
  recordedByName: null,
  phoneHint: "••3210",
  emailHint: null,
};
export const MESSAGE_ID = "7d8e9f0a-1b2c-4d3e-8f4a-5b6c7d8e9f0a";
export const MESSAGES: ClientMessagesResponse = {
  messages: [
    {
      id: "6c7d8e9f-0a1b-4c2d-8e3f-4a5b6c7d8e9f",
      channel: "whatsapp",
      kind: "appointment_reminder",
      toHint: "••3210",
      body: "Fictional Valley Clinic: a reminder of your appointment on Fri 19 Dec, 11:00 am. To change it, contact the practice.",
      status: "sent",
      error: null,
      createdAt: "2026-12-18T05:30:00Z",
      sentAt: "2026-12-18T05:30:02Z",
      createdByName: null,
    },
  ],
};
export const REMINDERS: ReminderSettings = { reminders: "off", messaging: "mock" };

type Answer = unknown | ApiRequestError;

/**
 * An API fake that answers by path (POSTs by "POST <path>", public POSTs by
 * "PUBLIC <path>", PUTs by "PUT <path>"). Each path takes a
 * list of answers; the last one repeats.
 */
export function fakeApi(answers: Record<string, Answer[]> = {}) {
  const queues: Record<string, Answer[]> = {
    "v1/me": [ME],
    clients: [CLIENTS],
    [paths.library]: [LIBRARY],
    [paths.phq9]: [PHQ9],
    [paths.rses]: [RSES],
    [paths.client]: [CLIENT_DETAIL],
    [paths.results]: [RESULTS],
    [paths.links]: [LINKS],
    [paths.report]: [REPORT],
    [paths.billingSettings]: [BILLING_SETTINGS],
    [paths.invoices]: [INVOICES],
    [`${paths.invoices}/${INVOICE_ID}`]: [ISSUED],
    [paths.unbilled]: [UNBILLED],
    [paths.resources]: [RESOURCES],
    [paths.shares]: [SHARES],
    [paths.preferences]: [PREFERENCES],
    [paths.messages]: [MESSAGES],
    [paths.reminders]: [REMINDERS],
    ...answers,
  };
  const answer = (key: string) => {
    const queue = queues[key];
    if (!queue) throw new ApiRequestError(404, "not_found", "Not found.");
    const next = queue.length > 1 ? queue.shift() : queue[0];
    if (next instanceof ApiRequestError) throw next;
    return next;
  };
  const get = vi.fn(async (...[path]: [path: string, schema: unknown, options?: { query?: Record<string, string | undefined> }]) =>
    answer(path === "v1/me" ? "v1/me" : path.endsWith("/clients") ? "clients" : path)
  );
  const post = vi.fn(async (...[path]: [path: string, body: unknown, schema?: unknown]) => answer(`POST ${path}`));
  const put = vi.fn(async (...[path]: [path: string, body: unknown, schema?: unknown]) => answer(`PUT ${path}`));
  const postPublic = vi.fn(async (...[path]: [path: string, body: unknown, schema?: unknown]) => answer(`PUBLIC ${path}`));
  const upload = vi.fn(async (...[path]: [path: string, form: FormData, schema: unknown]) => answer(`UPLOAD ${path}`));
  const download = vi.fn(async (...[path]: [path: string]) => answer(`DOWNLOAD ${path}`));
  const downloadPublic = vi.fn(async (...[path]: [path: string, body: unknown]) => answer(`PUBLIC DOWNLOAD ${path}`));
  return { get, post, put, postPublic, upload, download, downloadPublic } as unknown as ApiClient & {
    get: typeof get;
    post: typeof post;
    put: typeof put;
    postPublic: typeof postPublic;
    upload: typeof upload;
    download: typeof download;
    downloadPublic: typeof downloadPublic;
  };
}
