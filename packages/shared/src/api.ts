/**
 * The KashCare API contract: request and response shapes shared by the API
 * (apps/api) and the therapist app (apps/app). The API validates what it
 * receives with these schemas and documents what it returns with them.
 */
import { z } from "zod";

import { ROLES } from "./permissions.js";

export const roleSchema = z.enum(ROLES);
export const tenantTypeSchema = z.enum(["solo", "clinic", "campus"]);
export const clientStatusSchema = z.enum(["active", "discharged", "archived"]);
export const consentStatusSchema = z.enum(["pending", "granted", "revoked"]);

export const membershipSchema = z.object({
  practiceId: z.guid(),
  practiceName: z.string(),
  practiceType: tenantTypeSchema,
  isDemo: z.boolean(),
  roles: z.array(roleSchema),
});
export type Membership = z.infer<typeof membershipSchema>;

export const meResponseSchema = z.object({
  user: z.object({
    id: z.guid(),
    email: z.string().nullable(),
    aal: z.enum(["aal1", "aal2"]),
  }),
  /**
   * True when the user has a verified MFA factor but this session hasn't
   * completed the second step. Their practices stay hidden until it has.
   */
  mfaRequired: z.boolean(),
  memberships: z.array(membershipSchema),
});
export type MeResponse = z.infer<typeof meResponseSchema>;

export const clientListQuerySchema = z.object({
  search: z.string().trim().max(80).optional(),
  status: clientStatusSchema.optional(),
  clinicianId: z.guid().optional(),
});
export type ClientListQuery = z.infer<typeof clientListQuerySchema>;

export const clientListItemSchema = z.object({
  id: z.guid(),
  code: z.string(),
  name: z.string(),
  status: clientStatusSchema,
  clinicianId: z.guid().nullable(),
  clinicianName: z.string().nullable(),
  nextSessionAt: z.string().nullable(),
  lastSessionAt: z.string().nullable(),
  therapyConsent: consentStatusSchema.nullable(),
});
export type ClientListItem = z.infer<typeof clientListItemSchema>;

export const clientListResponseSchema = z.object({ clients: z.array(clientListItemSchema) });
export type ClientListResponse = z.infer<typeof clientListResponseSchema>;

export const episodeStatusSchema = z.enum(["open", "on_hold", "closed"]);

export const clientEpisodeSchema = z.object({
  id: z.guid(),
  status: episodeStatusSchema,
  startDate: z.string(),
  endDate: z.string().nullable(),
  clinicianName: z.string().nullable(),
  /** Whether the caller is assigned to this episode and can open its records. */
  canOpen: z.boolean(),
});
export type ClientEpisode = z.infer<typeof clientEpisodeSchema>;

export const clientDetailResponseSchema = z.object({
  client: z.object({
    id: z.guid(),
    code: z.string(),
    name: z.string(),
    status: clientStatusSchema,
    clinicianName: z.string().nullable(),
  }),
  episodes: z.array(clientEpisodeSchema),
});
export type ClientDetailResponse = z.infer<typeof clientDetailResponseSchema>;

// ---------------------------------------------------------------------------
// Assessment library
// ---------------------------------------------------------------------------

export const assessmentSummarySchema = z.object({
  id: z.guid(),
  code: z.string(),
  name: z.string(),
  shortName: z.string(),
  measures: z.string().nullable(),
  description: z.string().nullable(),
  version: z.number().int(),
  itemCount: z.number().int(),
  minScore: z.number().int(),
  maxScore: z.number().int(),
  /** False when the publisher gives no cut-offs: only the total is shown. */
  hasBands: z.boolean(),
  /** Part of KashCare's library rather than one the practice added. */
  builtIn: z.boolean(),
  sourceCitation: z.string().nullable(),
  sourceUrl: z.string().nullable(),
  /** The licence position as the publisher states it. Not legal advice. */
  licenceNote: z.string().nullable(),
  /** Whether a lawyer has confirmed the scale may be used in KashCare. */
  licenceReviewed: z.boolean(),
});
export type AssessmentSummary = z.infer<typeof assessmentSummarySchema>;

export const assessmentLibraryResponseSchema = z.object({ assessments: z.array(assessmentSummarySchema) });
export type AssessmentLibraryResponse = z.infer<typeof assessmentLibraryResponseSchema>;

export const assessmentDetailSchema = assessmentSummarySchema.extend({
  stem: z.string().nullable(),
  items: z.array(z.object({ id: z.string(), text: z.string() })),
  options: z.array(z.object({ value: z.number().int(), label: z.string() })),
  /** 1-based item numbers scored from the other end of the scale. */
  reverseItems: z.array(z.number().int()),
  bands: z.array(z.object({ min: z.number().int(), max: z.number().int(), label: z.string() })),
  /** Items the clinician is told about when the answer is at or above `atLeast`. */
  flagItems: z.array(z.object({ item: z.number().int(), atLeast: z.number().int() })),
});
export type AssessmentDetail = z.infer<typeof assessmentDetailSchema>;

export const assessmentResultSchema = z.object({
  id: z.guid(),
  assessmentId: z.guid(),
  code: z.string(),
  name: z.string(),
  shortName: z.string(),
  totalScore: z.number().int(),
  minScore: z.number().int(),
  maxScore: z.number().int(),
  /** The publisher's band for the total, as recorded by the database. Null when the scale has none. */
  severityBand: z.string().nullable(),
  /** Answers as given, in item order. */
  answers: z.array(z.number().int()),
  /** 1-based items answered at or above their flag value. */
  flaggedItems: z.array(z.number().int()),
  administeredAt: z.string(),
  /** Only the clinician who recorded a result can remove it. */
  administeredById: z.guid().nullable(),
  administeredByName: z.string().nullable(),
  episodeId: z.guid(),
  sessionId: z.guid().nullable(),
  /** Completed by the client through a link, rather than in session. */
  viaLink: z.boolean(),
});
export type AssessmentResult = z.infer<typeof assessmentResultSchema>;

export const clientAssessmentsResponseSchema = z.object({ results: z.array(assessmentResultSchema) });
export type ClientAssessmentsResponse = z.infer<typeof clientAssessmentsResponseSchema>;

export const recordAssessmentRequestSchema = z.object({
  episodeId: z.guid(),
  assessmentId: z.guid(),
  /** One answer per item, in item order. The database checks each against the scale and scores it. */
  answers: z.array(z.number().int().min(0).max(10)).min(1).max(200),
});
export type RecordAssessmentRequest = z.infer<typeof recordAssessmentRequestSchema>;

export const removeAssessmentRequestSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});
export type RemoveAssessmentRequest = z.infer<typeof removeAssessmentRequestSchema>;

// ---------------------------------------------------------------------------
// Assessment links (clients complete an assessment without an account)
// ---------------------------------------------------------------------------

/** A link's secret: 64 lowercase hex characters. It travels in the link's #fragment and in request bodies, never in a URL path or query. */
export const linkTokenSchema = z.string().regex(/^[0-9a-f]{64}$/);

export const createAssessmentLinkRequestSchema = z.object({
  episodeId: z.guid(),
  assessmentId: z.guid(),
});
export type CreateAssessmentLinkRequest = z.infer<typeof createAssessmentLinkRequestSchema>;

export const assessmentLinkCreatedSchema = z.object({
  id: z.guid(),
  /** Shown once. KashCare stores only a hash of it. */
  token: linkTokenSchema,
  expiresAt: z.string(),
});
export type AssessmentLinkCreated = z.infer<typeof assessmentLinkCreatedSchema>;

export const assessmentLinkStatusSchema = z.enum(["waiting", "completed", "expired", "cancelled"]);

export const assessmentLinkSchema = z.object({
  id: z.guid(),
  assessmentId: z.guid(),
  shortName: z.string(),
  episodeId: z.guid(),
  status: assessmentLinkStatusSchema,
  createdAt: z.string(),
  expiresAt: z.string(),
  completedAt: z.string().nullable(),
  createdByName: z.string().nullable(),
  resultId: z.guid().nullable(),
});
export type AssessmentLink = z.infer<typeof assessmentLinkSchema>;

export const clientAssessmentLinksResponseSchema = z.object({ links: z.array(assessmentLinkSchema) });
export type ClientAssessmentLinksResponse = z.infer<typeof clientAssessmentLinksResponseSchema>;

export const openLinkRequestSchema = z.object({ token: linkTokenSchema });
export type OpenLinkRequest = z.infer<typeof openLinkRequestSchema>;

/** What a client sees: the practice and the scale. Nothing about the client, and no scoring. */
export const linkFormSchema = z.object({
  practiceName: z.string(),
  shortName: z.string(),
  name: z.string(),
  stem: z.string().nullable(),
  items: z.array(z.object({ id: z.string(), text: z.string() })),
  options: z.array(z.object({ value: z.number().int(), label: z.string() })),
  expiresAt: z.string(),
});
export type LinkForm = z.infer<typeof linkFormSchema>;

export const submitLinkRequestSchema = z.object({
  token: linkTokenSchema,
  answers: z.array(z.number().int().min(0).max(10)).min(1).max(200),
});
export type SubmitLinkRequest = z.infer<typeof submitLinkRequestSchema>;

/** A client's results for printing. Opening it is recorded as an export. */
export const assessmentReportResponseSchema = z.object({
  practiceName: z.string(),
  generatedAt: z.string(),
  client: clientDetailResponseSchema.shape.client,
  results: z.array(assessmentResultSchema),
});
export type AssessmentReportResponse = z.infer<typeof assessmentReportResponseSchema>;

// ---------------------------------------------------------------------------
// Billing (amounts in paise; dates as YYYY-MM-DD in India time)
// ---------------------------------------------------------------------------
const dateOnly = z.iso.date();
const paise = z.number().int().min(0).max(10_000_000);
export const MAX_INVOICE_LINES = 50;

export const invoiceStatusSchema = z.enum(["draft", "issued", "partially_paid", "paid", "waived", "void"]);
export type InvoiceStatus = z.infer<typeof invoiceStatusSchema>;
export const paymentMethodSchema = z.enum(["upi", "card", "cash", "bank_transfer"]);
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

export const billingSettingsSchema = z.object({
  practiceName: z.string(),
  legalName: z.string().nullable(),
  billingAddress: z.string().nullable(),
  gstin: z.string().nullable(),
  stateCode: z.string().nullable(),
  sacCode: z.string().nullable(),
  gstEnabled: z.boolean(),
  invoiceDueDays: z.number().int(),
  defaultFeePaise: z.number().int(),
});
export type BillingSettings = z.infer<typeof billingSettingsSchema>;

const optionalText = (max: number) => z.string().trim().max(max).nullable();
export const updateBillingSettingsRequestSchema = z
  .object({
    legalName: optionalText(120),
    billingAddress: optionalText(300),
    gstin: z.string().trim().toUpperCase().regex(/^([0-9]{2}[A-Z0-9]{13})?$/, "Enter a 15-character GSTIN.").nullable(),
    stateCode: z.string().regex(/^([0-9]{2})?$/).nullable(),
    sacCode: z.string().trim().regex(/^([0-9]{4,8})?$/, "Enter a 4 to 8 digit SAC code.").nullable(),
    gstEnabled: z.boolean(),
    invoiceDueDays: z.number().int().min(0).max(90),
    defaultFeePaise: paise,
  })
  .strict();
export type UpdateBillingSettingsRequest = z.infer<typeof updateBillingSettingsRequestSchema>;

export const invoiceLineInputSchema = z
  .object({
    sessionId: z.guid().nullable().optional(),
    description: z.string().trim().max(200).optional(),
    amountPaise: paise.optional(),
    waived: z.boolean().optional(),
  })
  .strict()
  .refine((line) => line.sessionId || (line.description && line.amountPaise !== undefined), {
    message: "A line needs a session, or a description and an amount.",
  });
export type InvoiceLineInput = z.infer<typeof invoiceLineInputSchema>;

const linesSchema = z.array(invoiceLineInputSchema).min(1).max(MAX_INVOICE_LINES);
const notesSchema = z.string().trim().max(500).nullable().optional();

export const createInvoiceRequestSchema = z
  .object({ clientId: z.guid(), lines: linesSchema, dueOn: dateOnly.nullable().optional(), notes: notesSchema })
  .strict();
export type CreateInvoiceRequest = z.infer<typeof createInvoiceRequestSchema>;

export const updateInvoiceRequestSchema = z
  .object({ lines: linesSchema, dueOn: dateOnly.nullable(), notes: notesSchema, placeOfSupply: z.string().regex(/^[0-9]{2}$/).nullable().optional() })
  .strict();
export type UpdateInvoiceRequest = z.infer<typeof updateInvoiceRequestSchema>;

export const issueInvoiceRequestSchema = z.object({ issuedOn: dateOnly.optional() }).strict();
export type IssueInvoiceRequest = z.infer<typeof issueInvoiceRequestSchema>;
export const issuedInvoiceSchema = z.object({ number: z.string() });

export const reasonRequestSchema = z.object({ reason: z.string().trim().min(3, "Give a short reason.").max(500) }).strict();
export type ReasonRequest = z.infer<typeof reasonRequestSchema>;

export const recordPaymentRequestSchema = z
  .object({
    amountPaise: z.number().int().min(1).max(100_000_000),
    method: paymentMethodSchema,
    receivedOn: dateOnly,
    reference: z.string().trim().max(80).nullable().optional(),
  })
  .strict();
export type RecordPaymentRequest = z.infer<typeof recordPaymentRequestSchema>;

export const createdIdSchema = z.object({ id: z.guid() });
export type CreatedId = z.infer<typeof createdIdSchema>;

export const unbilledSessionSchema = z.object({
  sessionId: z.guid(),
  startsAt: z.string(),
  kind: z.enum(["individual", "group"]),
  status: z.enum(["completed", "no_show"]),
  clinicianName: z.string().nullable(),
  feePaise: z.number().int().nullable(),
  description: z.string(),
});
export type UnbilledSession = z.infer<typeof unbilledSessionSchema>;
export const unbilledSessionsResponseSchema = z.object({ sessions: z.array(unbilledSessionSchema) });

export const invoiceSummarySchema = z.object({
  id: z.guid(),
  number: z.string().nullable(),
  status: invoiceStatusSchema,
  clientId: z.guid(),
  clientName: z.string(),
  clientCode: z.string(),
  issuedOn: z.string().nullable(),
  dueOn: z.string().nullable(),
  totalPaise: z.number().int(),
  paidPaise: z.number().int(),
  overdue: z.boolean(),
});
export type InvoiceSummary = z.infer<typeof invoiceSummarySchema>;

export const invoiceListQuerySchema = z.object({
  status: z.enum(["draft", "open", "overdue", "paid", "void"]).optional(),
  clientId: z.guid().optional(),
});
export type InvoiceListQuery = z.infer<typeof invoiceListQuerySchema>;
export const invoiceListResponseSchema = z.object({ invoices: z.array(invoiceSummarySchema) });
export type InvoiceListResponse = z.infer<typeof invoiceListResponseSchema>;

export const refundSchema = z.object({
  id: z.guid(),
  amountPaise: z.number().int(),
  method: paymentMethodSchema,
  /** pending: with the gateway; succeeded: money returned; failed: the gateway couldn't. */
  status: z.enum(["pending", "succeeded", "failed"]),
  reason: z.string(),
  refundedAt: z.string().nullable(),
  createdAt: z.string(),
  createdByName: z.string().nullable(),
});
export type Refund = z.infer<typeof refundSchema>;

export const invoiceDetailSchema = z.object({
  id: z.guid(),
  number: z.string().nullable(),
  status: invoiceStatusSchema,
  clientId: z.guid(),
  billToName: z.string(),
  billToCode: z.string(),
  issuedOn: z.string().nullable(),
  dueOn: z.string().nullable(),
  subtotalPaise: z.number().int(),
  cgstPaise: z.number().int(),
  sgstPaise: z.number().int(),
  igstPaise: z.number().int(),
  totalPaise: z.number().int(),
  paidPaise: z.number().int(),
  gstRateBp: z.number().int(),
  placeOfSupply: z.string().nullable(),
  sacCode: z.string().nullable(),
  notes: z.string().nullable(),
  sellerName: z.string(),
  sellerAddress: z.string().nullable(),
  sellerGstin: z.string().nullable(),
  sellerStateCode: z.string().nullable(),
  voidedAt: z.string().nullable(),
  voidReason: z.string().nullable(),
  replacesInvoiceId: z.guid().nullable(),
  replacesNumber: z.string().nullable(),
  replacedById: z.guid().nullable(),
  lines: z.array(
    z.object({ id: z.guid(), sessionId: z.guid().nullable(), description: z.string(), amountPaise: z.number().int(), waived: z.boolean() })
  ),
  payments: z.array(
    z.object({
      id: z.guid(),
      amountPaise: z.number().int(),
      method: paymentMethodSchema,
      reference: z.string().nullable(),
      receivedAt: z.string(),
      recordedByName: z.string().nullable(),
      reversedAt: z.string().nullable(),
      reverseReason: z.string().nullable(),
      /** Paid through a payment link (the gateway), not recorded by hand. */
      online: z.boolean(),
      refunds: z.array(refundSchema),
    })
  ),
  /** The link that works now, if any. Its secret was shown once, when it was made. */
  paymentLink: z.object({ id: z.guid(), createdAt: z.string(), expiresAt: z.string() }).nullable(),
});
export type InvoiceDetail = z.infer<typeof invoiceDetailSchema>;

// Payment links: front desk copies one; the client pays without an account.
export const paymentLinkCreatedSchema = z.object({ id: z.guid(), token: z.string(), expiresAt: z.string() });
export type PaymentLinkCreated = z.infer<typeof paymentLinkCreatedSchema>;

/** The invoice as a client sees it from a payment link: no client name. */
export const payInvoiceSchema = z.object({
  practiceName: z.string(),
  sellerName: z.string().nullable(),
  sellerAddress: z.string().nullable(),
  sellerGstin: z.string().nullable(),
  number: z.string(),
  issuedOn: z.string(),
  dueOn: z.string().nullable(),
  lines: z.array(z.object({ description: z.string(), amountPaise: z.number().int(), waived: z.boolean() })),
  subtotalPaise: z.number().int(),
  cgstPaise: z.number().int(),
  sgstPaise: z.number().int(),
  igstPaise: z.number().int(),
  totalPaise: z.number().int(),
  paidPaise: z.number().int(),
  balancePaise: z.number().int(),
  expiresAt: z.string(),
  /** False when this server takes no online payments. */
  onlinePayments: z.boolean(),
});
export type PayInvoice = z.infer<typeof payInvoiceSchema>;

export const onlineMethodSchema = z.enum(["upi", "card"]);
export const startCheckoutRequestSchema = z.object({ token: linkTokenSchema, method: onlineMethodSchema }).strict();
export type StartCheckoutRequest = z.infer<typeof startCheckoutRequestSchema>;
export const checkoutSchema = z.object({ orderId: z.string(), amountPaise: z.number().int(), gateway: z.literal("mock") });
export type Checkout = z.infer<typeof checkoutSchema>;

/** The mock gateway's pretend checkout: what the "payer" chose. No money moves. */
export const mockGatewayPayRequestSchema = z
  .object({ orderId: z.string().regex(/^order_[0-9a-f]{24}$/), outcome: z.enum(["success", "failure"]) })
  .strict();
export type MockGatewayPayRequest = z.infer<typeof mockGatewayPayRequestSchema>;
export const mockGatewayPayResponseSchema = z.object({ status: z.enum(["captured", "failed"]) });
export type MockGatewayPayResponse = z.infer<typeof mockGatewayPayResponseSchema>;

export const refundRequestSchema = z
  .object({
    amountPaise: z.number().int().min(1).max(100_000_000),
    reason: z.string().trim().min(3, "Give a short reason.").max(500),
    /** How the money went back: needed for payments recorded by hand; online ones go back the way they came. */
    method: paymentMethodSchema.nullable().optional(),
  })
  .strict();
export type RefundRequest = z.infer<typeof refundRequestSchema>;
export const refundCreatedSchema = z.object({ id: z.guid(), status: z.enum(["pending", "succeeded", "failed"]) });
export type RefundCreated = z.infer<typeof refundCreatedSchema>;

// Reports (billing roles)
export const reportRangeQuerySchema = z.object({ from: dateOnly, to: dateOnly }).refine((q) => q.from <= q.to, {
  message: "The start date must be on or before the end date.",
});
export type ReportRangeQuery = z.infer<typeof reportRangeQuerySchema>;

export const collectionsReportSchema = z.object({
  from: z.string(),
  to: z.string(),
  rows: z.array(
    z.object({
      day: z.string(),
      method: paymentMethodSchema,
      receivedPaise: z.number().int(),
      payments: z.number().int(),
      refundedPaise: z.number().int(),
      refunds: z.number().int(),
    })
  ),
});
export type CollectionsReport = z.infer<typeof collectionsReportSchema>;

export const AGEING_BUCKETS = ["current", "1-30", "31-60", "61-90", "90+"] as const;
export type AgeingBucket = (typeof AGEING_BUCKETS)[number];
export const outstandingReportSchema = z.object({
  asOf: z.string(),
  invoices: z.array(
    z.object({
      invoiceId: z.guid(),
      number: z.string(),
      clientId: z.guid(),
      clientName: z.string(),
      issuedOn: z.string(),
      dueOn: z.string().nullable(),
      totalPaise: z.number().int(),
      balancePaise: z.number().int(),
      daysPastDue: z.number().int(),
      bucket: z.enum(AGEING_BUCKETS),
    })
  ),
});
export type OutstandingReport = z.infer<typeof outstandingReportSchema>;

/** Which ageing bucket an invoice is in, from how many days past due it is. */
export function ageingBucket(daysPastDue: number): AgeingBucket {
  if (daysPastDue <= 0) return "current";
  if (daysPastDue <= 30) return "1-30";
  if (daysPastDue <= 60) return "31-60";
  if (daysPastDue <= 90) return "61-90";
  return "90+";
}

export const gstSummaryReportSchema = z.object({
  from: z.string(),
  to: z.string(),
  months: z.array(
    z.object({
      month: z.string(),
      invoices: z.number().int(),
      taxablePaise: z.number().int(),
      cgstPaise: z.number().int(),
      sgstPaise: z.number().int(),
      igstPaise: z.number().int(),
      totalPaise: z.number().int(),
    })
  ),
});
export type GstSummaryReport = z.infer<typeof gstSummaryReportSchema>;

// ---------------------------------------------------------------------------
// Resource library
// ---------------------------------------------------------------------------

/** Largest file a practice can add, and how much all its files may take. Mirrors the database. */
export const MAX_RESOURCE_FILE_BYTES = 10 * 1024 * 1024;
export const RESOURCE_TYPES = ["application/pdf", "image/png", "image/jpeg"] as const;
export const resourceKindSchema = z.enum(["file", "link"]);
export type ResourceKind = z.infer<typeof resourceKindSchema>;

/**
 * What the practice may do with a resource. Only practitioner_only resources
 * can't be shared with clients; the database enforces it.
 */
export const resourceRightsSchema = z.enum(["own_work", "licensed", "open_licence", "practitioner_only"]);
export type ResourceRights = z.infer<typeof resourceRightsSchema>;
export const RESOURCE_RIGHTS: Record<ResourceRights, { label: string; hint: string; shareable: boolean }> = {
  own_work: { label: "Our own work", hint: "Written or made by the practice.", shareable: true },
  licensed: { label: "Licensed to share with clients", hint: "We hold a licence that lets us give it to clients.", shareable: true },
  open_licence: { label: "Public domain or open licence", hint: "Free to share, for example Creative Commons. Credit the source.", shareable: true },
  practitioner_only: { label: "For practitioners only", hint: "For reference by staff. Can't be shared with clients.", shareable: false },
};

const httpsUrl = z
  .string()
  .trim()
  .max(2000, "Keep the address under 2,000 characters.")
  .regex(/^https:\/\/\S{4,}$/, "Use a full address starting with https://.");

/** Title, description, rights and source: what both adding and editing set. */
const resourceFields = {
  title: z.string().trim().min(2, "Give it a title (at least 2 characters).").max(200, "Keep the title under 200 characters."),
  description: z.string().trim().max(2000, "Keep the description under 2,000 characters.").optional(),
  rights: resourceRightsSchema,
  source: z.string().trim().max(300, "Keep the source under 300 characters.").optional(),
};

/** Adding a link. A file is added as multipart form data with the same fields and a `file` part. */
export const createLinkResourceRequestSchema = z.object({ kind: z.literal("link"), url: httpsUrl, ...resourceFields }).strict();
export type CreateLinkResourceRequest = z.infer<typeof createLinkResourceRequestSchema>;
/** The text fields sent with a file upload. */
export const createFileResourceFieldsSchema = z.object({ kind: z.literal("file"), ...resourceFields }).strict();
export type CreateFileResourceFields = z.infer<typeof createFileResourceFieldsSchema>;

export const updateResourceRequestSchema = z.object({ ...resourceFields, url: httpsUrl.optional() }).strict();
export type UpdateResourceRequest = z.infer<typeof updateResourceRequestSchema>;

export const libraryResourceSchema = z.object({
  id: z.guid(),
  kind: resourceKindSchema,
  title: z.string(),
  description: z.string().nullable(),
  url: z.string().nullable(),
  fileName: z.string().nullable(),
  mimeType: z.enum(RESOURCE_TYPES).nullable(),
  sizeBytes: z.number().int().nullable(),
  rights: resourceRightsSchema,
  source: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  createdByName: z.string().nullable(),
  archivedAt: z.string().nullable(),
  fileRemovedAt: z.string().nullable(),
  /** Whether the caller may edit or archive it: its author, or an owner or clinic admin. */
  canEdit: z.boolean(),
  /** Shares with clients that still work. */
  activeShares: z.number().int(),
});
export type LibraryResource = z.infer<typeof libraryResourceSchema>;

export const resourceLibraryResponseSchema = z.object({
  resources: z.array(libraryResourceSchema),
  allowance: z.object({ usedBytes: z.number().int(), limitBytes: z.number().int() }),
});
export type ResourceLibraryResponse = z.infer<typeof resourceLibraryResponseSchema>;

export const shareResourceRequestSchema = z
  .object({ resourceId: z.guid(), validDays: z.number().int().min(1).max(90).default(30) })
  .strict();
export type ShareResourceRequest = z.input<typeof shareResourceRequestSchema>;
export const resourceShareCreatedSchema = z.object({ id: z.guid(), token: linkTokenSchema, expiresAt: z.string() });
export type ResourceShareCreated = z.infer<typeof resourceShareCreatedSchema>;

export const resourceShareStatusSchema = z.enum(["active", "expired", "cancelled", "unavailable"]);
export const resourceShareSchema = z.object({
  id: z.guid(),
  resourceId: z.guid(),
  title: z.string(),
  kind: resourceKindSchema,
  status: resourceShareStatusSchema,
  createdAt: z.string(),
  expiresAt: z.string(),
  createdByName: z.string().nullable(),
  openCount: z.number().int(),
  lastOpenedAt: z.string().nullable(),
});
export type ResourceShare = z.infer<typeof resourceShareSchema>;
export const clientResourceSharesResponseSchema = z.object({ shares: z.array(resourceShareSchema) });
export type ClientResourceSharesResponse = z.infer<typeof clientResourceSharesResponseSchema>;

/** What a client sees from a shared link: the practice and the resource. Nothing about the client. */
export const sharedResourceSchema = z.object({
  practiceName: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  kind: resourceKindSchema,
  url: z.string().nullable(),
  fileName: z.string().nullable(),
  mimeType: z.enum(RESOURCE_TYPES).nullable(),
  sizeBytes: z.number().int().nullable(),
  source: z.string().nullable(),
  expiresAt: z.string(),
});
export type SharedResource = z.infer<typeof sharedResourceSchema>;

// ---------------------------------------------------------------------------
// Messages and reminders
// ---------------------------------------------------------------------------

/** When appointment reminders go: never (the default), a day before, or a day and two hours before. */
export const REMINDER_TIMINGS = ["off", "24h", "24h_2h"] as const;
export const reminderTimingSchema = z.enum(REMINDER_TIMINGS);
export type ReminderTiming = z.infer<typeof reminderTimingSchema>;
export const REMINDER_TIMING_LABELS: Record<ReminderTiming, string> = {
  off: "Off",
  "24h": "24 hours before",
  "24h_2h": "24 hours and 2 hours before",
};
export const reminderSettingsSchema = z.object({
  reminders: reminderTimingSchema,
  /** Whether a sender is set up. With none, nothing is sent even when reminders are on. */
  messaging: z.enum(["mock", "off"]),
});
export type ReminderSettings = z.infer<typeof reminderSettingsSchema>;
export const updateReminderSettingsRequestSchema = z.object({ reminders: reminderTimingSchema });
export type UpdateReminderSettingsRequest = z.infer<typeof updateReminderSettingsRequestSchema>;

export const MESSAGE_CHANNELS = ["whatsapp", "email"] as const;
export const messageChannelSchema = z.enum(MESSAGE_CHANNELS);
export type MessageChannel = z.infer<typeof messageChannelSchema>;
export const MESSAGE_CHANNEL_LABELS: Record<MessageChannel, string> = { whatsapp: "WhatsApp", email: "Email" };

export const HOW_AGREED = ["in_person", "phone", "written", "online_form"] as const;
export const howAgreedSchema = z.enum(HOW_AGREED);
export type HowAgreed = z.infer<typeof howAgreedSchema>;
export const HOW_AGREED_LABELS: Record<HowAgreed, string> = {
  in_person: "In person",
  phone: "On the phone",
  written: "In writing",
  online_form: "Online form",
};

export const contactPreferencesSchema = z.object({
  whatsapp: z.boolean(),
  email: z.boolean(),
  howAgreed: howAgreedSchema.nullable(),
  recordedAt: z.string().nullable(),
  recordedByName: z.string().nullable(),
  /** The end of the phone number and the shape of the email on file, or null when there is none. */
  phoneHint: z.string().nullable(),
  emailHint: z.string().nullable(),
});
export type ContactPreferences = z.infer<typeof contactPreferencesSchema>;

export const updateContactPreferencesRequestSchema = z
  .object({ whatsapp: z.boolean(), email: z.boolean(), howAgreed: howAgreedSchema.nullable() })
  .refine((value) => !(value.whatsapp || value.email) || value.howAgreed !== null, {
    message: "Choose how the client agreed.",
    path: ["howAgreed"],
  });
export type UpdateContactPreferencesRequest = z.infer<typeof updateContactPreferencesRequestSchema>;

export const MESSAGE_KINDS = ["appointment_reminder", "assessment_link", "payment_link", "resource_link"] as const;
export const messageKindSchema = z.enum(MESSAGE_KINDS);
export type MessageKind = z.infer<typeof messageKindSchema>;
export const MESSAGE_KIND_LABELS: Record<MessageKind, string> = {
  appointment_reminder: "Appointment reminder",
  assessment_link: "Assessment link",
  payment_link: "Payment link",
  resource_link: "Resource link",
};

export const clientMessageSchema = z.object({
  id: z.uuid(),
  channel: messageChannelSchema,
  kind: messageKindSchema,
  toHint: z.string(),
  body: z.string(),
  status: z.enum(["queued", "sent", "failed"]),
  error: z.string().nullable(),
  createdAt: z.string(),
  sentAt: z.string().nullable(),
  createdByName: z.string().nullable(),
});
export type ClientMessage = z.infer<typeof clientMessageSchema>;
export const clientMessagesResponseSchema = z.object({ messages: z.array(clientMessageSchema) });
export type ClientMessagesResponse = z.infer<typeof clientMessagesResponseSchema>;

/** Send a link just made (its secret, as returned when it was made) to the client. */
export const sendLinkMessageRequestSchema = z.object({
  kind: z.enum(["assessment_link", "payment_link", "resource_link"]),
  token: z.string().regex(/^[0-9a-f]{64}$/, "That link isn't valid."),
  channel: messageChannelSchema,
});
export type SendLinkMessageRequest = z.infer<typeof sendLinkMessageRequestSchema>;

export const healthResponseSchema = z.object({ status: z.literal("ok") });
export const readinessResponseSchema = z.object({ status: z.enum(["ok", "unavailable"]), database: z.enum(["ok", "unavailable"]) });

/** Every error the API returns has this shape. `code` is stable; `message` is for people. */
export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string().optional(),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
