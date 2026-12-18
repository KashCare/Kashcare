import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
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
  clientMessageSchema,
  clientMessagesResponseSchema,
  contactPreferencesSchema,
  reminderSettingsSchema,
  sendLinkMessageRequestSchema,
  updateContactPreferencesRequestSchema,
  updateReminderSettingsRequestSchema,
  type ClientMessage,
  type ClientMessagesResponse,
  type ContactPreferences,
  type ReminderSettings,
  type SendLinkMessageRequest,
  type UpdateContactPreferencesRequest,
  type UpdateReminderSettingsRequest,
} from "@kashcare/shared";

import { CurrentUser } from "../auth/auth.guard.js";
import { ApiError, notFound } from "../common/api-error.js";
import { openApiSchema } from "../common/openapi.js";
import { UuidPipe, ZodPipe } from "../common/validation.js";
import type { ApiConfig } from "../config.js";
import type { Database, Identity, SqlClient } from "../db/database.js";
import { requirePermission } from "../practices/practice-access.js";
import { API_CONFIG, DATABASE, MESSAGING } from "../tokens.js";
import type { Messaging } from "./sender.js";

const iso = (value: Date | string) => new Date(value).toISOString();
const isoOrNull = (value: Date | string | null) => (value === null ? null : iso(value));

const errors = {
  forbidden: ApiForbiddenResponse({ schema: openApiSchema(apiErrorSchema) }),
  notFound: ApiNotFoundResponse({ schema: openApiSchema(apiErrorSchema) }),
  rule: ApiUnprocessableEntityResponse({ schema: openApiSchema(apiErrorSchema) }),
};

/** Where each kind of link opens in the app. The secret goes after "#", so it never reaches a server log. */
const LINK_PATHS: Record<SendLinkMessageRequest["kind"], string> = {
  assessment_link: "/complete",
  payment_link: "/pay",
  resource_link: "/resource",
};

@ApiTags("messages")
@ApiBearerAuth()
@Controller("v1/practices/:practiceId/reminder-settings")
export class ReminderSettingsController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MESSAGING) private readonly messaging: Messaging
  ) {}

  @Get()
  @ApiOkResponse({ schema: openApiSchema(reminderSettingsSchema) })
  @errors.forbidden
  @errors.notFound
  async read(@CurrentUser() identity: Identity, @Param("practiceId", new UuidPipe()) practiceId: string): Promise<ReminderSettings> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "practice", "read", "all");
      const { rows } = await sql.query<{ reminders: ReminderSettings["reminders"] }>("select kashcare.reminder_settings($1) as reminders", [practiceId]);
      return { reminders: rows[0].reminders, messaging: this.messaging.mode };
    });
  }

  @Put()
  @HttpCode(204)
  @ApiNoContentResponse()
  @errors.forbidden
  @errors.notFound
  @errors.rule
  async update(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Body(new ZodPipe(updateReminderSettingsRequestSchema)) body: UpdateReminderSettingsRequest
  ): Promise<void> {
    await this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "practice", "update", "all");
      await sql.query("select kashcare.update_reminder_settings($1, $2)", [practiceId, body.reminders]);
    });
  }
}

type PreferencesRow = {
  whatsapp: boolean;
  email: boolean;
  how_agreed: ContactPreferences["howAgreed"];
  recorded_at: Date | string | null;
  recorded_by_name: string | null;
  phone_hint: string | null;
  email_hint: string | null;
};

type MessageRow = {
  id: string;
  channel: ClientMessage["channel"];
  kind: ClientMessage["kind"];
  to_hint: string;
  body: string;
  status: ClientMessage["status"];
  error: string | null;
  created_at: Date | string;
  sent_at: Date | string | null;
  created_by_name: string | null;
};

const toMessage = (row: MessageRow): ClientMessage => ({
  id: row.id,
  channel: row.channel,
  kind: row.kind,
  toHint: row.to_hint,
  body: row.body,
  status: row.status,
  error: row.error,
  createdAt: iso(row.created_at),
  sentAt: isoOrNull(row.sent_at),
  createdByName: row.created_by_name,
});

async function readPreferences(sql: SqlClient, practiceId: string, clientId: string): Promise<ContactPreferences> {
  const { rows } = await sql.query<PreferencesRow>("select * from kashcare.contact_preferences($1, $2)", [practiceId, clientId]);
  const row = rows[0];
  return {
    whatsapp: row.whatsapp,
    email: row.email,
    howAgreed: row.how_agreed,
    recordedAt: isoOrNull(row.recorded_at),
    recordedByName: row.recorded_by_name,
    phoneHint: row.phone_hint,
    emailHint: row.email_hint,
  };
}

/**
 * A client's agreement to messages, the messages sent to them, and sending
 * them a link. Who may do what is checked here and again in the database.
 */
@ApiTags("messages")
@ApiBearerAuth()
@Controller("v1/practices/:practiceId/clients/:clientId")
export class ClientMessagesController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(MESSAGING) private readonly messaging: Messaging
  ) {}

  @Get("contact-preferences")
  @ApiOkResponse({ schema: openApiSchema(contactPreferencesSchema) })
  @errors.forbidden
  @errors.notFound
  async preferences(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("clientId", new UuidPipe()) clientId: string
  ): Promise<ContactPreferences> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "contact_preferences", "read", "team");
      return readPreferences(sql, practiceId, clientId);
    });
  }

  @Put("contact-preferences")
  @ApiOkResponse({ schema: openApiSchema(contactPreferencesSchema) })
  @errors.forbidden
  @errors.notFound
  @errors.rule
  async updatePreferences(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("clientId", new UuidPipe()) clientId: string,
    @Body(new ZodPipe(updateContactPreferencesRequestSchema)) body: UpdateContactPreferencesRequest
  ): Promise<ContactPreferences> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "contact_preferences", "update", "team");
      await sql.query("select kashcare.set_contact_preferences($1, $2, $3, $4, $5)", [
        practiceId,
        clientId,
        body.whatsapp,
        body.email,
        body.whatsapp || body.email ? body.howAgreed : null,
      ]);
      return readPreferences(sql, practiceId, clientId);
    });
  }

  @Get("messages")
  @ApiOkResponse({ schema: openApiSchema(clientMessagesResponseSchema) })
  @errors.forbidden
  @errors.notFound
  async list(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("clientId", new UuidPipe()) clientId: string
  ): Promise<ClientMessagesResponse> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "client_message", "read", "team");
      const { rows } = await sql.query<MessageRow>("select * from kashcare.list_client_messages($1, $2)", [practiceId, clientId]);
      return { messages: rows.map(toMessage) };
    });
  }

  /**
   * Sends a link the caller has just made to the client. The message is
   * queued first (the database checks the link, the caller and the client's
   * permission), sent, and its outcome recorded. The stored text never holds
   * the link.
   */
  @Post("messages")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiCreatedResponse({ schema: openApiSchema(clientMessageSchema) })
  @errors.forbidden
  @errors.notFound
  @errors.rule
  @ApiTooManyRequestsResponse({ schema: openApiSchema(apiErrorSchema) })
  @ApiServiceUnavailableResponse({ schema: openApiSchema(apiErrorSchema) })
  async sendLink(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("clientId", new UuidPipe()) clientId: string,
    @Body(new ZodPipe(sendLinkMessageRequestSchema)) body: SendLinkMessageRequest
  ): Promise<ClientMessage> {
    const sender = this.messaging.sender;
    if (!sender) throw new ApiError(503, "messaging_off", "Sending messages isn't set up yet. Copy the link and send it yourself.");

    const queued = await this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "client_message", "create", "team");
      const { rows } = await sql.query<{ id: string; to_address: string; body: string }>(
        "select * from kashcare.send_link_message($1, $2, $3, $4, $5)",
        [practiceId, clientId, body.kind, body.token, body.channel]
      );
      return rows[0];
    });

    const address = `${this.config.appOrigins[0]}${LINK_PATHS[body.kind]}#${body.token}`;
    let ref: string | null = null;
    let error: string | null = null;
    try {
      ref = await sender.send({ channel: body.channel, to: queued.to_address, body: queued.body.replace("[link]", address) });
    } catch {
      error = "The message couldn't be sent.";
    }

    return this.db.asUser(identity, async (sql) => {
      await sql.query("select kashcare.finish_link_message($1, $2, $3)", [queued.id, ref, error]);
      const { rows } = await sql.query<MessageRow>("select * from kashcare.list_client_messages($1, $2) where id = $3", [practiceId, clientId, queued.id]);
      if (!rows[0]) throw notFound("message_not_found", "That message wasn't found.");
      return toMessage(rows[0]);
    });
  }
}
