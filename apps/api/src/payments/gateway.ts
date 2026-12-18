/**
 * Online payments through a mock gateway. No money moves.
 *
 * The shape follows a real Indian payment gateway: KashCare creates an
 * order, the payer pays on the gateway's own page, and the gateway tells
 * KashCare what happened in a callback signed with a shared key. A payment
 * counts only when a correctly signed callback says it was captured; the
 * payer's browser never confirms anything. Refunds work the same way.
 *
 * Here the "gateway" lives in this process: MockGateway stands in for the
 * gateway's checkout page and its refund API, and delivers each signed
 * callback to GatewayEvents, the same handler the webhook route uses.
 * Swapping in a real gateway means replacing MockGateway and the signature
 * scheme; the database side stays as it is.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { ApiError } from "../common/api-error.js";
import { log } from "../common/log.js";
import type { Database } from "../db/database.js";

/** How far a callback's timestamp may be from now (replays outside it are refused). */
export const SIGNATURE_TOLERANCE_SECONDS = 300;
export const SIGNATURE_HEADER = "x-mock-gateway-signature";

/** `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">` */
export function signPayload(secret: string, body: string, timestamp = Math.floor(Date.now() / 1000)): string {
  const mac = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  return `t=${timestamp},v1=${mac}`;
}

export function verifySignature(secret: string, body: string, header: string | undefined, now = Math.floor(Date.now() / 1000)): boolean {
  const match = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(header ?? "");
  if (!match) return false;
  const timestamp = Number(match[1]);
  if (Math.abs(now - timestamp) > SIGNATURE_TOLERANCE_SECONDS) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest();
  const given = Buffer.from(match[2], "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export type GatewayEvent =
  | { id: string; type: "payment.captured"; orderId: string; paymentId: string; amountPaise: number }
  | { id: string; type: "payment.failed"; orderId: string }
  | { id: string; type: "refund.processed"; refundId: string }
  | { id: string; type: "refund.failed"; refundId: string };

const ID = /^[a-z]{2,8}_[0-9a-f]{8,32}$/;

function parseEvent(body: string): GatewayEvent | null {
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const e = value as Record<string, unknown>;
  const id = (key: string) => typeof e[key] === "string" && ID.test(e[key] as string);
  if (!id("id")) return null;
  switch (e.type) {
    case "payment.captured":
      return id("orderId") && id("paymentId") && Number.isInteger(e.amountPaise) ? (e as GatewayEvent) : null;
    case "payment.failed":
      return id("orderId") ? (e as GatewayEvent) : null;
    case "refund.processed":
    case "refund.failed":
      return id("refundId") ? (e as GatewayEvent) : null;
    default:
      return null;
  }
}

/**
 * Handles the gateway's signed callbacks. Checks the signature first; only
 * then does anything run, as the kashcare_payment_gateway database role.
 * Each event is safe to receive twice.
 */
export class GatewayEvents {
  constructor(
    private readonly db: Database,
    private readonly secret: string
  ) {}

  async handle(body: string, signature: string | undefined): Promise<{ changed: boolean }> {
    if (!verifySignature(this.secret, body, signature)) {
      throw new ApiError(401, "signature_invalid", "The callback signature is missing or wrong.");
    }
    const event = parseEvent(body);
    if (!event) throw new ApiError(400, "event_invalid", "The callback isn't an event this server understands.");
    const changed = await this.db.asGateway(async (sql) => {
      const run = async (text: string, params: unknown[]) => (await sql.query<{ changed: boolean }>(text, params)).rows[0].changed;
      switch (event.type) {
        case "payment.captured":
          return run("select kashcare_gateway.payment_captured($1, $2, $3) as changed", [event.orderId, event.paymentId, event.amountPaise]);
        case "payment.failed":
          return run("select kashcare_gateway.payment_failed($1) as changed", [event.orderId]);
        case "refund.processed":
          return run("select kashcare_gateway.refund_processed($1) as changed", [event.refundId]);
        case "refund.failed":
          return run("select kashcare_gateway.refund_failed($1) as changed", [event.refundId]);
      }
    });
    log.info("gateway.event", { type: event.type, changed });
    return { changed };
  }
}

type Order = { amountPaise: number; createdAt: number };

/** Orders are forgotten after an hour; the payer starts again. */
const ORDER_TTL_MS = 60 * 60 * 1000;
const MAX_ORDERS = 10_000;

/**
 * The pretend gateway: remembers the orders KashCare created and, when the
 * pretend checkout page reports what the payer chose, sends KashCare the
 * signed callback a real gateway would.
 */
export class MockGateway {
  private readonly orders = new Map<string, Order>();

  constructor(
    private readonly secret: string,
    private readonly deliver: (body: string, signature: string) => Promise<unknown>
  ) {}

  createOrder(orderId: string, amountPaise: number): void {
    this.forgetOld();
    if (this.orders.size >= MAX_ORDERS) this.orders.delete(this.orders.keys().next().value as string);
    this.orders.set(orderId, { amountPaise, createdAt: Date.now() });
  }

  /** The payer finished (or abandoned) the pretend checkout. */
  async completeOrder(orderId: string, outcome: "success" | "failure"): Promise<"captured" | "failed"> {
    this.forgetOld();
    const order = this.orders.get(orderId);
    if (!order) throw new ApiError(404, "order_not_found", "That payment wasn't started here, or has expired. Go back and start again.");
    this.orders.delete(orderId);
    const event: GatewayEvent =
      outcome === "success"
        ? { id: eventId(), type: "payment.captured", orderId, paymentId: `pay_${hex(12)}`, amountPaise: order.amountPaise }
        : { id: eventId(), type: "payment.failed", orderId };
    await this.send(event);
    return outcome === "success" ? "captured" : "failed";
  }

  /** Refunds part of a captured payment. A real gateway confirms later; this one at once. */
  async refund(refundId: string): Promise<void> {
    await this.send({ id: eventId(), type: "refund.processed", refundId });
  }

  private async send(event: GatewayEvent) {
    const body = JSON.stringify(event);
    await this.deliver(body, signPayload(this.secret, body));
  }

  private forgetOld() {
    const cutoff = Date.now() - ORDER_TTL_MS;
    for (const [id, order] of this.orders) {
      if (order.createdAt < cutoff) this.orders.delete(id);
    }
  }
}

const hex = (bytes: number) => randomBytes(bytes).toString("hex");
const eventId = () => `evt_${hex(12)}`;

export type Payments = { gateway: MockGateway; events: GatewayEvents } | null;

/** Online payments for this process, or null when they're off. */
export function createPayments(mode: "mock" | "off", secret: string | null, db: Database): Payments {
  if (mode === "off") return null;
  const key = secret ?? hex(32);
  const events = new GatewayEvents(db, key);
  const gateway = new MockGateway(key, (body, signature) => events.handle(body, signature));
  return { gateway, events };
}

export const onlinePaymentsOff = () => new ApiError(503, "online_payments_off", "Online payments aren't available here.");
