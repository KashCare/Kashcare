import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiQuery,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import {
  apiErrorSchema,
  billingSettingsSchema,
  createdIdSchema,
  createInvoiceRequestSchema,
  invoiceDetailSchema,
  invoiceListQuerySchema,
  invoiceListResponseSchema,
  issuedInvoiceSchema,
  issueInvoiceRequestSchema,
  paymentLinkCreatedSchema,
  refundCreatedSchema,
  refundRequestSchema,
  type PaymentLinkCreated,
  type RefundCreated,
  type RefundRequest,
  reasonRequestSchema,
  recordPaymentRequestSchema,
  unbilledSessionsResponseSchema,
  updateBillingSettingsRequestSchema,
  updateInvoiceRequestSchema,
  type BillingSettings,
  type CreatedId,
  type CreateInvoiceRequest,
  type InvoiceDetail,
  type InvoiceListQuery,
  type InvoiceListResponse,
  type InvoiceSummary,
  type IssueInvoiceRequest,
  type ReasonRequest,
  type RecordPaymentRequest,
  type UnbilledSession,
  type UpdateBillingSettingsRequest,
  type UpdateInvoiceRequest,
} from "@kashcare/shared";

import { CurrentUser } from "../auth/auth.guard.js";
import { ApiError, notFound } from "../common/api-error.js";
import { log } from "../common/log.js";
import { iso, isoDate } from "../common/dates.js";
import { openApiSchema } from "../common/openapi.js";
import { UuidPipe, ZodPipe } from "../common/validation.js";
import type { Database, Identity, SqlClient } from "../db/database.js";
import { requirePermission } from "../practices/practice-access.js";
import { onlinePaymentsOff, type Payments } from "../payments/gateway.js";
import { DATABASE, PAYMENTS } from "../tokens.js";

const errors = {
  forbidden: ApiForbiddenResponse({ schema: openApiSchema(apiErrorSchema) }),
  notFound: ApiNotFoundResponse({ schema: openApiSchema(apiErrorSchema) }),
  rule: ApiUnprocessableEntityResponse({ schema: openApiSchema(apiErrorSchema) }),
};

type SettingsRow = {
  name: string;
  legal_name: string | null;
  billing_address: string | null;
  gstin: string | null;
  state_code: string | null;
  sac_code: string | null;
  gst_enabled: boolean;
  invoice_due_days: number;
  default_fee_paise: number;
};

/** A practice's billing details: legal name, address, GST and defaults. */
@ApiTags("billing")
@ApiBearerAuth()
@Controller("v1/practices/:practiceId/billing-settings")
export class BillingSettingsController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get()
  @ApiOkResponse({ schema: openApiSchema(billingSettingsSchema) })
  @errors.forbidden
  @errors.notFound
  async read(@CurrentUser() identity: Identity, @Param("practiceId", new UuidPipe()) practiceId: string): Promise<BillingSettings> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "billing", "read", "all");
      return readSettings(sql, practiceId);
    });
  }

  /** Owners and clinic admins only. GST needs the legal name, address, GSTIN, state and SAC code. */
  @Put()
  @ApiOkResponse({ schema: openApiSchema(billingSettingsSchema) })
  @errors.forbidden
  @errors.notFound
  @errors.rule
  async update(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Body(new ZodPipe(updateBillingSettingsRequestSchema)) body: UpdateBillingSettingsRequest
  ): Promise<BillingSettings> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "practice", "update", "all");
      await sql.query("select kashcare.update_billing_settings($1, $2, $3, $4, $5, $6, $7, $8, $9)", [
        practiceId,
        body.legalName || null,
        body.billingAddress || null,
        body.gstin || null,
        body.stateCode || null,
        body.sacCode || null,
        body.gstEnabled,
        body.invoiceDueDays,
        body.defaultFeePaise,
      ]);
      return readSettings(sql, practiceId);
    });
  }
}

async function readSettings(sql: SqlClient, practiceId: string): Promise<BillingSettings> {
  const { rows } = await sql.query<SettingsRow>(
    `select name, legal_name, billing_address, gstin, state_code, sac_code, gst_enabled, invoice_due_days, default_fee_paise
       from kashcare.tenants where id = $1`,
    [practiceId]
  );
  const row = rows[0];
  if (!row) throw notFound("practice_not_found", "That practice wasn't found.");
  return {
    practiceName: row.name,
    legalName: row.legal_name,
    billingAddress: row.billing_address,
    gstin: row.gstin,
    stateCode: row.state_code,
    sacCode: row.sac_code,
    gstEnabled: row.gst_enabled,
    invoiceDueDays: row.invoice_due_days,
    defaultFeePaise: row.default_fee_paise,
  };
}

type UnbilledRow = {
  session_id: string;
  starts_at: Date | string;
  kind: UnbilledSession["kind"];
  status: UnbilledSession["status"];
  clinician_name: string | null;
  fee_paise: number | null;
  description: string;
};

/** A client's completed or missed sessions that aren't on an invoice yet. */
@ApiTags("billing")
@ApiBearerAuth()
@Controller("v1/practices/:practiceId/clients/:clientId/unbilled-sessions")
export class UnbilledSessionsController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get()
  @ApiOkResponse({ schema: openApiSchema(unbilledSessionsResponseSchema) })
  @errors.forbidden
  @errors.notFound
  async list(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("clientId", new UuidPipe()) clientId: string
  ) {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "billing", "create", "all");
      const { rows } = await sql.query<UnbilledRow>("select * from kashcare.unbilled_sessions($1, $2)", [practiceId, clientId]);
      return {
        sessions: rows.map((row) => ({
          sessionId: row.session_id,
          startsAt: iso(row.starts_at),
          kind: row.kind,
          status: row.status,
          clinicianName: row.clinician_name,
          feePaise: row.fee_paise,
          description: row.description,
        })),
      };
    });
  }
}

type InvoiceRow = {
  id: string;
  number: string | null;
  status: InvoiceSummary["status"];
  client_id: string;
  client_name: string;
  client_code: string;
  issued_on: Date | string | null;
  due_on: Date | string | null;
  total_paise: number;
  paid_paise: number;
  overdue: boolean;
};

type DetailJson = Omit<InvoiceDetail, "paidPaise" | "payments"> & {
  tenantId: string;
  payments: (Omit<InvoiceDetail["payments"][number], "receivedAt" | "reversedAt"> & { receivedAt: string; reversedAt: string | null })[];
};

/**
 * Invoices. Owners, clinic admins and front desk write them; clinicians read
 * their own clients'. Every change goes through a database function, which
 * checks the role again, calculates totals and GST, and keeps issued
 * invoices unchanged.
 */
@ApiTags("billing")
@ApiBearerAuth()
@Controller("v1/practices/:practiceId/invoices")
export class InvoicesController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(PAYMENTS) private readonly payments: Payments
  ) {}

  @Get()
  @ApiQuery({ name: "status", required: false, enum: invoiceListQuerySchema.shape.status.unwrap().options })
  @ApiQuery({ name: "clientId", required: false })
  @ApiOkResponse({ schema: openApiSchema(invoiceListResponseSchema) })
  @errors.forbidden
  @errors.notFound
  async list(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Query(new ZodPipe(invoiceListQuerySchema)) query: InvoiceListQuery
  ): Promise<InvoiceListResponse> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "billing", "read", "team");
      const { rows } = await sql.query<InvoiceRow>("select * from kashcare.list_invoices($1, $2, $3)", [
        practiceId,
        query.status ?? null,
        query.clientId ?? null,
      ]);
      return {
        invoices: rows.map((row) => ({
          id: row.id,
          number: row.number,
          status: row.status,
          clientId: row.client_id,
          clientName: row.client_name,
          clientCode: row.client_code,
          issuedOn: isoDate(row.issued_on),
          dueOn: isoDate(row.due_on),
          totalPaise: row.total_paise,
          paidPaise: row.paid_paise,
          overdue: row.overdue,
        })),
      };
    });
  }

  @Post()
  @ApiCreatedResponse({ schema: openApiSchema(createdIdSchema) })
  @errors.forbidden
  @errors.notFound
  @errors.rule
  async create(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Body(new ZodPipe(createInvoiceRequestSchema)) body: CreateInvoiceRequest
  ): Promise<CreatedId> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "billing", "create", "all");
      const { rows } = await sql.query<{ id: string }>("select kashcare.create_invoice($1, $2, $3::jsonb, $4, $5) as id", [
        practiceId,
        body.clientId,
        JSON.stringify(body.lines),
        body.dueOn ?? null,
        body.notes ?? null,
      ]);
      return { id: rows[0].id };
    });
  }

  @Get(":invoiceId")
  @ApiOkResponse({ schema: openApiSchema(invoiceDetailSchema) })
  @errors.forbidden
  @errors.notFound
  async detail(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("invoiceId", new UuidPipe()) invoiceId: string
  ): Promise<InvoiceDetail> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "billing", "read", "team");
      return readInvoice(sql, practiceId, invoiceId);
    });
  }

  /** Changes a draft: its lines, due date, notes and (with GST) place of supply. */
  @Put(":invoiceId")
  @ApiOkResponse({ schema: openApiSchema(invoiceDetailSchema) })
  @errors.forbidden
  @errors.notFound
  @errors.rule
  async update(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("invoiceId", new UuidPipe()) invoiceId: string,
    @Body(new ZodPipe(updateInvoiceRequestSchema)) body: UpdateInvoiceRequest
  ): Promise<InvoiceDetail> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "billing", "update", "all");
      await requireInvoice(sql, practiceId, invoiceId);
      await sql.query("select kashcare.update_invoice_draft($1, $2::jsonb, $3, $4, $5)", [
        invoiceId,
        JSON.stringify(body.lines),
        body.dueOn,
        body.notes ?? null,
        body.placeOfSupply ?? null,
      ]);
      return readInvoice(sql, practiceId, invoiceId);
    });
  }

  /** Gives a draft its number and freezes it. */
  @Post(":invoiceId/issue")
  @HttpCode(200)
  @ApiOkResponse({ schema: openApiSchema(issuedInvoiceSchema) })
  @errors.forbidden
  @errors.notFound
  @errors.rule
  async issue(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("invoiceId", new UuidPipe()) invoiceId: string,
    @Body(new ZodPipe(issueInvoiceRequestSchema)) body: IssueInvoiceRequest
  ) {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "billing", "update", "all");
      await requireInvoice(sql, practiceId, invoiceId);
      const { rows } = await sql.query<{ number: string }>("select kashcare.issue_invoice($1, $2) as number", [invoiceId, body.issuedOn ?? null]);
      return { number: rows[0].number };
    });
  }

  @Post(":invoiceId/discard")
  @HttpCode(204)
  @ApiNoContentResponse()
  @errors.forbidden
  @errors.notFound
  @errors.rule
  async discard(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("invoiceId", new UuidPipe()) invoiceId: string
  ): Promise<void> {
    await this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "billing", "update", "all");
      await requireInvoice(sql, practiceId, invoiceId);
      await sql.query("select kashcare.discard_invoice_draft($1)", [invoiceId]);
    });
  }

  /** Voids an issued invoice with a reason. Payments against it must be reversed first. */
  @Post(":invoiceId/void")
  @HttpCode(204)
  @ApiNoContentResponse()
  @errors.forbidden
  @errors.notFound
  @errors.rule
  async void(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("invoiceId", new UuidPipe()) invoiceId: string,
    @Body(new ZodPipe(reasonRequestSchema)) body: ReasonRequest
  ): Promise<void> {
    await this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "billing", "update", "all");
      await requireInvoice(sql, practiceId, invoiceId);
      await sql.query("select kashcare.void_invoice($1, $2)", [invoiceId, body.reason]);
    });
  }

  /** A new draft with a void invoice's lines. */
  @Post(":invoiceId/reissue")
  @ApiCreatedResponse({ schema: openApiSchema(createdIdSchema) })
  @errors.forbidden
  @errors.notFound
  @errors.rule
  async reissue(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("invoiceId", new UuidPipe()) invoiceId: string
  ): Promise<CreatedId> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "billing", "create", "all");
      await requireInvoice(sql, practiceId, invoiceId);
      const { rows } = await sql.query<{ id: string }>("select kashcare.reissue_invoice($1) as id", [invoiceId]);
      return { id: rows[0].id };
    });
  }

  /** A payment received outside KashCare (cash, UPI, card or bank transfer). */
  @Post(":invoiceId/payments")
  @ApiCreatedResponse({ schema: openApiSchema(createdIdSchema) })
  @errors.forbidden
  @errors.notFound
  @errors.rule
  async recordPayment(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("invoiceId", new UuidPipe()) invoiceId: string,
    @Body(new ZodPipe(recordPaymentRequestSchema)) body: RecordPaymentRequest
  ): Promise<CreatedId> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "billing", "create", "all");
      await requireInvoice(sql, practiceId, invoiceId);
      const { rows } = await sql.query<{ id: string }>("select kashcare.record_payment($1, $2, $3, $4, $5) as id", [
        invoiceId,
        body.amountPaise,
        body.method,
        body.receivedOn,
        body.reference ?? null,
      ]);
      return { id: rows[0].id };
    });
  }

  /**
   * A link the client pays this invoice through, without an account. The
   * secret is returned once; any earlier link for the invoice stops working.
   */
  @Post(":invoiceId/payment-link")
  @ApiCreatedResponse({ schema: openApiSchema(paymentLinkCreatedSchema) })
  @ApiServiceUnavailableResponse({ schema: openApiSchema(apiErrorSchema) })
  @errors.forbidden
  @errors.notFound
  @errors.rule
  async createPaymentLink(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("invoiceId", new UuidPipe()) invoiceId: string
  ): Promise<PaymentLinkCreated> {
    if (!this.payments) throw onlinePaymentsOff();
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "billing", "create", "all");
      await requireInvoice(sql, practiceId, invoiceId);
      const { rows } = await sql.query<{ id: string; token: string; expires_at: Date | string }>(
        "select * from kashcare.create_payment_link($1)",
        [invoiceId]
      );
      return { id: rows[0].id, token: rows[0].token, expiresAt: iso(rows[0].expires_at) };
    });
  }

  @Post(":invoiceId/payment-link/:linkId/cancel")
  @HttpCode(204)
  @ApiNoContentResponse()
  @errors.forbidden
  @errors.notFound
  @errors.rule
  async cancelPaymentLink(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("invoiceId", new UuidPipe()) invoiceId: string,
    @Param("linkId", new UuidPipe()) linkId: string
  ): Promise<void> {
    await this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "billing", "update", "all");
      await requireInvoice(sql, practiceId, invoiceId);
      const link = await sql.query("select 1 from kashcare.payment_links where id = $1 and invoice_id = $2", [linkId, invoiceId]);
      if (link.rows.length === 0) throw notFound("link_not_found", "That link wasn't found.");
      await sql.query("select kashcare.revoke_payment_link($1)", [linkId]);
    });
  }

  /**
   * Refunds part or all of a payment, with a reason. A payment recorded by
   * hand is refunded by hand and counts at once; an online one goes back
   * through the gateway and counts when the gateway confirms it.
   */
  @Post(":invoiceId/payments/:paymentId/refunds")
  @ApiCreatedResponse({ schema: openApiSchema(refundCreatedSchema) })
  @errors.forbidden
  @errors.notFound
  @errors.rule
  async refund(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("invoiceId", new UuidPipe()) invoiceId: string,
    @Param("paymentId", new UuidPipe()) paymentId: string,
    @Body(new ZodPipe(refundRequestSchema)) body: RefundRequest
  ): Promise<RefundCreated> {
    const refund = await this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "billing", "update", "all");
      await requireInvoice(sql, practiceId, invoiceId);
      const payment = await sql.query("select 1 from kashcare.payments where id = $1 and invoice_id = $2", [paymentId, invoiceId]);
      if (payment.rows.length === 0) throw notFound("payment_not_found", "That payment wasn't found.");
      const { rows } = await sql.query<{ id: string; status: RefundCreated["status"]; provider: string; provider_ref: string | null }>(
        "select * from kashcare.refund_payment($1, $2, $3, $4)",
        [paymentId, body.amountPaise, body.reason, body.method ?? null]
      );
      return rows[0];
    });
    if (refund.provider === "manual") return { id: refund.id, status: refund.status };
    // Online: the refund is saved as pending first, then sent to the gateway,
    // whose signed callback marks it processed.
    if (!this.payments || !refund.provider_ref) return { id: refund.id, status: "pending" };
    try {
      await this.payments.gateway.refund(refund.provider_ref);
    } catch (error) {
      log.warn("gateway.refund_failed", { code: error instanceof ApiError ? error.code : "unknown" });
      return { id: refund.id, status: "pending" };
    }
    return { id: refund.id, status: "succeeded" };
  }

  /** A payment recorded in error: kept, marked reversed, no longer counted. */
  @Post(":invoiceId/payments/:paymentId/reverse")
  @HttpCode(204)
  @ApiNoContentResponse()
  @errors.forbidden
  @errors.notFound
  @errors.rule
  async reversePayment(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("invoiceId", new UuidPipe()) invoiceId: string,
    @Param("paymentId", new UuidPipe()) paymentId: string,
    @Body(new ZodPipe(reasonRequestSchema)) body: ReasonRequest
  ): Promise<void> {
    await this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "billing", "update", "all");
      await requireInvoice(sql, practiceId, invoiceId);
      const payment = await sql.query("select 1 from kashcare.payments where id = $1 and invoice_id = $2", [paymentId, invoiceId]);
      if (payment.rows.length === 0) throw notFound("payment_not_found", "That payment wasn't found.");
      await sql.query("select kashcare.reverse_payment($1, $2)", [paymentId, body.reason]);
    });
  }
}

/** The invoice must be in the practice in the address (and visible to the caller). */
async function requireInvoice(sql: SqlClient, practiceId: string, invoiceId: string) {
  const { rows } = await sql.query("select 1 from kashcare.invoices where id = $1 and tenant_id = $2", [invoiceId, practiceId]);
  if (rows.length === 0) throw notFound("invoice_not_found", "That invoice wasn't found.");
}

async function readInvoice(sql: SqlClient, practiceId: string, invoiceId: string): Promise<InvoiceDetail> {
  const { rows } = await sql.query<{ detail: DetailJson | null }>("select kashcare.invoice_detail($1) as detail", [invoiceId]);
  const detail = rows[0]?.detail;
  if (!detail || detail.tenantId !== practiceId) throw notFound("invoice_not_found", "That invoice wasn't found.");
  const { tenantId: _tenant, payments, ...rest } = detail;
  void _tenant;
  return {
    ...rest,
    issuedOn: isoDate(rest.issuedOn),
    dueOn: isoDate(rest.dueOn),
    voidedAt: rest.voidedAt === null ? null : iso(rest.voidedAt),
    // What stands: payments not reversed, less refunds the money has gone back for.
    paidPaise: payments
      .filter((p) => p.reversedAt === null)
      .reduce((sum, p) => sum + p.amountPaise - p.refunds.filter((r) => r.status === "succeeded").reduce((n, r) => n + r.amountPaise, 0), 0),
    payments: payments.map((p) => ({
      ...p,
      receivedAt: iso(p.receivedAt),
      reversedAt: p.reversedAt === null ? null : iso(p.reversedAt),
      refunds: p.refunds.map((r) => ({ ...r, createdAt: iso(r.createdAt), refundedAt: r.refundedAt === null ? null : iso(r.refundedAt) })),
    })),
    paymentLink: rest.paymentLink && { id: rest.paymentLink.id, createdAt: iso(rest.paymentLink.createdAt), expiresAt: iso(rest.paymentLink.expiresAt) },
  };
}
