import { Controller, Get, Inject, Param, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiForbiddenResponse, ApiOkResponse, ApiQuery, ApiTags, ApiUnprocessableEntityResponse } from "@nestjs/swagger";
import {
  ageingBucket,
  apiErrorSchema,
  collectionsReportSchema,
  gstSummaryReportSchema,
  outstandingReportSchema,
  reportRangeQuerySchema,
  type CollectionsReport,
  type GstSummaryReport,
  type OutstandingReport,
  type PaymentMethod,
  type ReportRangeQuery,
} from "@kashcare/shared";

import { CurrentUser } from "../auth/auth.guard.js";
import { isoDate } from "../common/dates.js";
import { openApiSchema } from "../common/openapi.js";
import { UuidPipe, ZodPipe } from "../common/validation.js";
import type { Database, Identity } from "../db/database.js";
import { requirePermission } from "../practices/practice-access.js";
import { DATABASE } from "../tokens.js";

const errors = {
  forbidden: ApiForbiddenResponse({ schema: openApiSchema(apiErrorSchema) }),
  rule: ApiUnprocessableEntityResponse({ schema: openApiSchema(apiErrorSchema) }),
};

/** Totals come back from Postgres as bigint strings. Amounts here stay far below 2^53. */
const int = (value: string | number) => Number(value);

/**
 * Billing reports for owners, clinic admins and front desk. Clinicians are
 * refused here, and the database returns nothing to anyone else.
 */
@ApiTags("billing reports")
@ApiBearerAuth()
@Controller("v1/practices/:practiceId/billing-reports")
export class BillingReportsController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Money received and refunded each day, by method (India time). */
  @Get("collections")
  @ApiQuery({ name: "from", type: String, example: "2026-12-01" })
  @ApiQuery({ name: "to", type: String, example: "2026-12-31" })
  @ApiOkResponse({ schema: openApiSchema(collectionsReportSchema) })
  @errors.forbidden
  @errors.rule
  async collections(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Query(new ZodPipe(reportRangeQuerySchema)) query: ReportRangeQuery
  ): Promise<CollectionsReport> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "billing", "read", "all");
      const { rows } = await sql.query<{
        day: Date | string;
        method: PaymentMethod;
        received_paise: string;
        payments: number;
        refunded_paise: string;
        refunds: number;
      }>("select * from kashcare.billing_collections($1, $2, $3)", [practiceId, query.from, query.to]);
      return {
        from: query.from,
        to: query.to,
        rows: rows.map((r) => ({
          day: isoDate(r.day) as string,
          method: r.method,
          receivedPaise: int(r.received_paise),
          payments: r.payments,
          refundedPaise: int(r.refunded_paise),
          refunds: r.refunds,
        })),
      };
    });
  }

  /** Issued invoices with something owing, by how long past due. */
  @Get("outstanding")
  @ApiOkResponse({ schema: openApiSchema(outstandingReportSchema) })
  @errors.forbidden
  async outstanding(@CurrentUser() identity: Identity, @Param("practiceId", new UuidPipe()) practiceId: string): Promise<OutstandingReport> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "billing", "read", "all");
      const { rows } = await sql.query<{
        invoice_id: string;
        number: string;
        client_id: string;
        client_name: string;
        issued_on: Date | string;
        due_on: Date | string | null;
        total_paise: number;
        balance_paise: number;
        days_past_due: number | null;
      }>("select * from kashcare.billing_outstanding($1)", [practiceId]);
      const today = await sql.query<{ d: Date | string }>("select kashcare_private.ist_today() as d");
      return {
        asOf: isoDate(today.rows[0].d) as string,
        invoices: rows.map((r) => ({
          invoiceId: r.invoice_id,
          number: r.number,
          clientId: r.client_id,
          clientName: r.client_name,
          issuedOn: isoDate(r.issued_on) as string,
          dueOn: isoDate(r.due_on),
          totalPaise: r.total_paise,
          balancePaise: r.balance_paise,
          daysPastDue: r.days_past_due ?? 0,
          bucket: ageingBucket(r.days_past_due ?? 0),
        })),
      };
    });
  }

  /** Issued invoices (not void) by month: taxable value and GST. */
  @Get("gst-summary")
  @ApiQuery({ name: "from", type: String, example: "2026-04-01" })
  @ApiQuery({ name: "to", type: String, example: "2027-03-31" })
  @ApiOkResponse({ schema: openApiSchema(gstSummaryReportSchema) })
  @errors.forbidden
  @errors.rule
  async gstSummary(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Query(new ZodPipe(reportRangeQuerySchema)) query: ReportRangeQuery
  ): Promise<GstSummaryReport> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "billing", "read", "all");
      const { rows } = await sql.query<{
        month: Date | string;
        invoices: number;
        taxable_paise: string;
        cgst_paise: string;
        sgst_paise: string;
        igst_paise: string;
        total_paise: string;
      }>("select * from kashcare.billing_gst_summary($1, $2, $3)", [practiceId, query.from, query.to]);
      return {
        from: query.from,
        to: query.to,
        months: rows.map((r) => ({
          month: (isoDate(r.month) as string).slice(0, 7),
          invoices: r.invoices,
          taxablePaise: int(r.taxable_paise),
          cgstPaise: int(r.cgst_paise),
          sgstPaise: int(r.sgst_paise),
          igstPaise: int(r.igst_paise),
          totalPaise: int(r.total_paise),
        })),
      };
    });
  }
}
