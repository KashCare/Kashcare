import { Body, Controller, Get, HttpCode, Inject, Param, Post } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import {
  apiErrorSchema,
  assessmentLinkCreatedSchema,
  clientAssessmentLinksResponseSchema,
  createAssessmentLinkRequestSchema,
  linkFormSchema,
  openLinkRequestSchema,
  submitLinkRequestSchema,
  type AssessmentLink,
  type AssessmentLinkCreated,
  type ClientAssessmentLinksResponse,
  type CreateAssessmentLinkRequest,
  type LinkForm,
  type OpenLinkRequest,
  type SubmitLinkRequest,
} from "@kashcare/shared";

import { CurrentUser, Public } from "../auth/auth.guard.js";
import { notFound } from "../common/api-error.js";
import { openApiSchema } from "../common/openapi.js";
import { UuidPipe, ZodPipe } from "../common/validation.js";
import type { Database, Identity } from "../db/database.js";
import { requirePermission } from "../practices/practice-access.js";
import { DATABASE } from "../tokens.js";

const iso = (value: Date | string) => new Date(value).toISOString();

type LinkRow = {
  id: string;
  assessment_id: string;
  short_name: string;
  episode_id: string;
  status: AssessmentLink["status"];
  created_at: Date | string;
  expires_at: Date | string;
  completed_at: Date | string | null;
  created_by_name: string | null;
  result_id: string | null;
};

/**
 * Links a clinician sends so a client can complete an assessment without an
 * account. The secret is returned once, when the link is made; the database
 * keeps only its hash.
 */
@ApiTags("assessment links")
@ApiBearerAuth()
@Controller("v1/practices/:practiceId/clients/:clientId/assessment-links")
export class ClientAssessmentLinksController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get()
  @ApiOkResponse({ schema: openApiSchema(clientAssessmentLinksResponseSchema) })
  @ApiForbiddenResponse({ schema: openApiSchema(apiErrorSchema) })
  @ApiNotFoundResponse({ schema: openApiSchema(apiErrorSchema) })
  async list(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("clientId", new UuidPipe()) clientId: string
  ): Promise<ClientAssessmentLinksResponse> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "assessment_result", "read", "team");
      const { rows } = await sql.query<LinkRow>("select * from kashcare.list_client_assessment_links($1, $2)", [practiceId, clientId]);
      return {
        links: rows.map((row) => ({
          id: row.id,
          assessmentId: row.assessment_id,
          shortName: row.short_name,
          episodeId: row.episode_id,
          status: row.status,
          createdAt: iso(row.created_at),
          expiresAt: iso(row.expires_at),
          completedAt: row.completed_at === null ? null : iso(row.completed_at),
          createdByName: row.created_by_name,
          resultId: row.result_id,
        })),
      };
    });
  }

  @Post()
  @ApiCreatedResponse({ schema: openApiSchema(assessmentLinkCreatedSchema) })
  @ApiForbiddenResponse({ schema: openApiSchema(apiErrorSchema) })
  @ApiNotFoundResponse({ schema: openApiSchema(apiErrorSchema) })
  @ApiUnprocessableEntityResponse({ schema: openApiSchema(apiErrorSchema) })
  async create(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("clientId", new UuidPipe()) clientId: string,
    @Body(new ZodPipe(createAssessmentLinkRequestSchema)) body: CreateAssessmentLinkRequest
  ): Promise<AssessmentLinkCreated> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "assessment_result", "create", "team");
      // The episode must be this client's, in this practice.
      const inPractice = await sql.query("select 1 from kashcare.clients where id = $1 and tenant_id = $2", [clientId, practiceId]);
      if (inPractice.rows.length === 0) throw notFound("client_not_found", "That client wasn't found.");
      const episode = await sql.query("select 1 from kashcare.client_episode_summaries($1) where id = $2", [clientId, body.episodeId]);
      if (episode.rows.length === 0) throw notFound("episode_not_found", "That episode wasn't found.");
      const { rows } = await sql.query<{ id: string; token: string; expires_at: Date | string }>(
        "select * from kashcare.create_assessment_link($1, $2)",
        [body.episodeId, body.assessmentId]
      );
      return { id: rows[0].id, token: rows[0].token, expiresAt: iso(rows[0].expires_at) };
    });
  }

  @Post(":linkId/cancel")
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiForbiddenResponse({ schema: openApiSchema(apiErrorSchema) })
  @ApiNotFoundResponse({ schema: openApiSchema(apiErrorSchema) })
  @ApiUnprocessableEntityResponse({ schema: openApiSchema(apiErrorSchema) })
  async cancel(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("clientId", new UuidPipe()) clientId: string,
    @Param("linkId", new UuidPipe()) linkId: string
  ): Promise<void> {
    await this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "assessment_result", "create", "team");
      // The link must belong to this client in this practice.
      const { rows } = await sql.query("select 1 from kashcare.list_client_assessment_links($1, $2) where id = $3", [practiceId, clientId, linkId]);
      if (rows.length === 0) throw notFound("link_not_found", "That link wasn't found.");
      await sql.query("select kashcare.revoke_assessment_link($1)", [linkId]);
    });
  }
}

/**
 * What a client calls from the link, without an account. Runs as `anon`,
 * which can reach only the kashcare_links functions. The secret travels in
 * the request body (never the URL), so it stays out of access logs. Every
 * unusable link gets the same answer.
 */
@ApiTags("assessment links")
@Controller("v1/public/assessment-links")
@Public()
@Throttle({ default: { limit: 30, ttl: 60_000 } })
export class PublicAssessmentLinksController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Post("open")
  @HttpCode(200)
  @ApiOkResponse({ schema: openApiSchema(linkFormSchema) })
  @ApiNotFoundResponse({ schema: openApiSchema(apiErrorSchema) })
  @ApiTooManyRequestsResponse({ schema: openApiSchema(apiErrorSchema) })
  async open(@Body(new ZodPipe(openLinkRequestSchema)) body: OpenLinkRequest): Promise<LinkForm> {
    return this.db.asAnon(async (sql) => {
      const { rows } = await sql.query<{
        practice_name: string;
        short_name: string;
        name: string;
        stem: string | null;
        items: { id: string; text: string }[];
        options: { value: number; label: string }[];
        expires_at: Date | string;
      }>("select * from kashcare_links.open($1)", [body.token]);
      const row = rows[0];
      return {
        practiceName: row.practice_name,
        shortName: row.short_name,
        name: row.name,
        stem: row.stem,
        items: row.items,
        options: row.options,
        expiresAt: iso(row.expires_at),
      };
    });
  }

  @Post("submit")
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ schema: openApiSchema(apiErrorSchema) })
  @ApiUnprocessableEntityResponse({ schema: openApiSchema(apiErrorSchema) })
  @ApiTooManyRequestsResponse({ schema: openApiSchema(apiErrorSchema) })
  async submit(@Body(new ZodPipe(submitLinkRequestSchema)) body: SubmitLinkRequest): Promise<void> {
    await this.db.asAnon((sql) => sql.query("select kashcare_links.submit($1, $2::jsonb)", [body.token, JSON.stringify(body.answers)]));
  }
}
