import { Body, Controller, HttpCode, Inject, Post, Req } from "@nestjs/common";
import {
  ApiExcludeController,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import {
  apiErrorSchema,
  checkoutSchema,
  mockGatewayPayRequestSchema,
  mockGatewayPayResponseSchema,
  openLinkRequestSchema,
  payInvoiceSchema,
  startCheckoutRequestSchema,
  type Checkout,
  type MockGatewayPayRequest,
  type MockGatewayPayResponse,
  type OpenLinkRequest,
  type PayInvoice,
  type StartCheckoutRequest,
} from "@kashcare/shared";
import type { Request } from "express";

import { Public } from "../auth/auth.guard.js";
import { ApiError, notFound } from "../common/api-error.js";
import { iso, isoDate } from "../common/dates.js";
import { openApiSchema } from "../common/openapi.js";
import { ZodPipe } from "../common/validation.js";
import type { Database } from "../db/database.js";
import { DATABASE, PAYMENTS } from "../tokens.js";
import { onlinePaymentsOff, SIGNATURE_HEADER, type Payments } from "./gateway.js";

type PayJson = Omit<PayInvoice, "onlinePayments">;

/**
 * What a client calls from a payment link, without an account. Runs as
 * `anon`, which can reach only the kashcare_pay functions. The secret travels
 * in the request body (never the URL). Every unusable link gets the same answer.
 */
@ApiTags("payment links")
@Controller("v1/public/payment-links")
@Public()
@Throttle({ default: { limit: 30, ttl: 60_000 } })
export class PublicPaymentLinksController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(PAYMENTS) private readonly payments: Payments
  ) {}

  @Post("open")
  @HttpCode(200)
  @ApiOkResponse({ schema: openApiSchema(payInvoiceSchema) })
  @ApiNotFoundResponse({ schema: openApiSchema(apiErrorSchema) })
  @ApiTooManyRequestsResponse({ schema: openApiSchema(apiErrorSchema) })
  async open(@Body(new ZodPipe(openLinkRequestSchema)) body: OpenLinkRequest): Promise<PayInvoice> {
    const invoice = await this.db.asAnon(async (sql) => {
      const { rows } = await sql.query<{ d: PayJson }>("select kashcare_pay.open($1) as d", [body.token]);
      return rows[0].d;
    });
    return {
      ...invoice,
      issuedOn: isoDate(invoice.issuedOn) as string,
      dueOn: isoDate(invoice.dueOn),
      expiresAt: iso(invoice.expiresAt),
      onlinePayments: this.payments !== null,
    };
  }

  /** Starts paying what is owed. Nothing counts until the gateway confirms it. */
  @Post("checkout")
  @HttpCode(200)
  @ApiOkResponse({ schema: openApiSchema(checkoutSchema) })
  @ApiNotFoundResponse({ schema: openApiSchema(apiErrorSchema) })
  @ApiUnprocessableEntityResponse({ schema: openApiSchema(apiErrorSchema) })
  @ApiServiceUnavailableResponse({ schema: openApiSchema(apiErrorSchema) })
  @ApiTooManyRequestsResponse({ schema: openApiSchema(apiErrorSchema) })
  async checkout(@Body(new ZodPipe(startCheckoutRequestSchema)) body: StartCheckoutRequest): Promise<Checkout> {
    if (!this.payments) throw onlinePaymentsOff();
    const order = await this.db.asAnon(async (sql) => {
      const { rows } = await sql.query<{ order_id: string; amount_paise: number }>("select * from kashcare_pay.start_checkout($1, $2)", [
        body.token,
        body.method,
      ]);
      return rows[0];
    });
    this.payments.gateway.createOrder(order.order_id, order.amount_paise);
    return { orderId: order.order_id, amountPaise: order.amount_paise, gateway: "mock" };
  }
}

/**
 * The mock gateway's pretend checkout page reports here what the payer
 * chose. A real gateway hosts this itself. Off (404) when online payments are off.
 */
@ApiTags("mock gateway")
@Controller("v1/public/mock-gateway")
@Public()
@Throttle({ default: { limit: 30, ttl: 60_000 } })
export class MockGatewayController {
  constructor(@Inject(PAYMENTS) private readonly payments: Payments) {}

  @Post("pay")
  @HttpCode(200)
  @ApiOkResponse({ schema: openApiSchema(mockGatewayPayResponseSchema) })
  @ApiNotFoundResponse({ schema: openApiSchema(apiErrorSchema) })
  async pay(@Body(new ZodPipe(mockGatewayPayRequestSchema)) body: MockGatewayPayRequest): Promise<MockGatewayPayResponse> {
    if (!this.payments) throw notFound("not_found", "Not found.");
    return { status: await this.payments.gateway.completeOrder(body.orderId, body.outcome) };
  }
}

type RawRequest = Request & { rawBody?: Buffer };

/**
 * The gateway's signed callbacks. The signature covers the exact bytes
 * received, so it is checked against the raw body. Not in the public API
 * description: only the gateway calls it.
 */
@ApiExcludeController()
@Controller("v1/webhooks/mock-gateway")
@Public()
export class MockGatewayWebhookController {
  constructor(@Inject(PAYMENTS) private readonly payments: Payments) {}

  @Post()
  @HttpCode(204)
  async receive(@Req() req: RawRequest): Promise<void> {
    if (!this.payments) throw notFound("not_found", "Not found.");
    if (!req.rawBody) throw new ApiError(400, "event_invalid", "The callback isn't an event this server understands.");
    await this.payments.events.handle(req.rawBody.toString("utf8"), req.header(SIGNATURE_HEADER));
  }
}
