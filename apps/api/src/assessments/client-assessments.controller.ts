import { Body, Controller, Get, HttpCode, Inject, Param, Post } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import {
  apiErrorSchema,
  assessmentResultSchema,
  clientAssessmentsResponseSchema,
  recordAssessmentRequestSchema,
  removeAssessmentRequestSchema,
  type AssessmentResult,
  type ClientAssessmentsResponse,
  type RecordAssessmentRequest,
  type RemoveAssessmentRequest,
} from "@kashcare/shared";

import { CurrentUser } from "../auth/auth.guard.js";
import { notFound } from "../common/api-error.js";
import { openApiSchema } from "../common/openapi.js";
import { UuidPipe, ZodPipe } from "../common/validation.js";
import type { Database, Identity, SqlClient } from "../db/database.js";
import { requirePermission } from "../practices/practice-access.js";
import { DATABASE } from "../tokens.js";

type ResultRow = {
  id: string;
  assessment_id: string;
  code: string;
  name: string;
  short_name: string | null;
  total_score: number;
  min_score: number;
  max_score: number;
  severity_band: string | null;
  answers: number[];
  flagged_items: number[];
  administered_at: Date | string;
  administered_by: string | null;
  administered_by_name: string | null;
  episode_id: string;
  session_id: string | null;
};

const toResult = (row: ResultRow): AssessmentResult => ({
  id: row.id,
  assessmentId: row.assessment_id,
  code: row.code,
  name: row.name,
  shortName: row.short_name ?? row.name,
  totalScore: row.total_score,
  minScore: row.min_score,
  maxScore: row.max_score,
  severityBand: row.severity_band,
  answers: row.answers,
  flaggedItems: row.flagged_items,
  administeredAt: new Date(row.administered_at).toISOString(),
  administeredById: row.administered_by,
  administeredByName: row.administered_by_name,
  episodeId: row.episode_id,
  sessionId: row.session_id,
});

/** A client's results, or one of them. The database logs every result it returns as a read. */
async function readResults(sql: SqlClient, practiceId: string, clientId: string, resultId: string | null = null) {
  const { rows } = await sql.query<ResultRow>(
    `select id, assessment_id, code, name, short_name, total_score, min_score, max_score, severity_band,
            answers, flagged_items, administered_at, administered_by, administered_by_name, episode_id, session_id
       from kashcare.list_client_assessments($1, $2, $3)`,
    [practiceId, clientId, resultId]
  );
  return rows.map(toResult);
}

/**
 * Assessment results for one client. Clinicians on the episode's care team
 * record and read them; the database scores each result, checks the answers
 * against the scale, and enforces who may do what. Answers and scores are
 * never logged.
 */
@ApiTags("assessments")
@ApiBearerAuth()
@Controller("v1/practices/:practiceId/clients/:clientId/assessment-results")
export class ClientAssessmentsController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get()
  @ApiOkResponse({ schema: openApiSchema(clientAssessmentsResponseSchema) })
  @ApiForbiddenResponse({ schema: openApiSchema(apiErrorSchema) })
  @ApiNotFoundResponse({ schema: openApiSchema(apiErrorSchema) })
  async list(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("clientId", new UuidPipe()) clientId: string
  ): Promise<ClientAssessmentsResponse> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "assessment_result", "read", "team");
      return { results: await readResults(sql, practiceId, clientId) };
    });
  }

  @Post()
  @ApiCreatedResponse({ schema: openApiSchema(assessmentResultSchema) })
  @ApiForbiddenResponse({ schema: openApiSchema(apiErrorSchema) })
  @ApiNotFoundResponse({ schema: openApiSchema(apiErrorSchema) })
  @ApiUnprocessableEntityResponse({ schema: openApiSchema(apiErrorSchema) })
  async record(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("clientId", new UuidPipe()) clientId: string,
    @Body(new ZodPipe(recordAssessmentRequestSchema)) body: RecordAssessmentRequest
  ): Promise<AssessmentResult> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "assessment_result", "create", "team");
      // RLS checks the caller is assigned to the episode; the triggers check
      // the episode is open and belongs to this client, then score it.
      const { rows } = await sql.query<{ id: string }>(
        `insert into kashcare.assessment_results (tenant_id, client_id, episode_id, assessment_id, answers)
         values ($1, $2, $3, $4, $5::jsonb)
         returning id`,
        [practiceId, clientId, body.episodeId, body.assessmentId, JSON.stringify(body.answers)]
      );
      const [result] = await readResults(sql, practiceId, clientId, rows[0].id);
      return result;
    });
  }

  /** Removes a result entered in error: a soft delete with a reason, by the clinician who recorded it. */
  @Post(":resultId/remove")
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiForbiddenResponse({ schema: openApiSchema(apiErrorSchema) })
  @ApiNotFoundResponse({ schema: openApiSchema(apiErrorSchema) })
  async remove(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("clientId", new UuidPipe()) clientId: string,
    @Param("resultId", new UuidPipe()) resultId: string,
    @Body(new ZodPipe(removeAssessmentRequestSchema)) body: RemoveAssessmentRequest
  ): Promise<void> {
    await this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "assessment_result", "delete", "own");
      // The result must belong to this client in this practice.
      const [result] = await readResults(sql, practiceId, clientId, resultId);
      if (!result) throw notFound("result_not_found", "That result wasn't found.");
      await sql.query("select kashcare.soft_delete('assessment_results', $1, $2)", [resultId, body.reason]);
    });
  }
}
