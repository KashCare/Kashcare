import { Controller, Get, Inject, Param } from "@nestjs/common";
import { ApiBearerAuth, ApiForbiddenResponse, ApiNotFoundResponse, ApiOkResponse, ApiTags } from "@nestjs/swagger";
import {
  apiErrorSchema,
  assessmentDetailSchema,
  assessmentLibraryResponseSchema,
  type AssessmentDetail,
  type AssessmentLibraryResponse,
  type AssessmentSummary,
} from "@kashcare/shared";

import { CurrentUser } from "../auth/auth.guard.js";
import { notFound } from "../common/api-error.js";
import { openApiSchema } from "../common/openapi.js";
import { UuidPipe } from "../common/validation.js";
import type { Database, Identity } from "../db/database.js";
import { requirePermission } from "../practices/practice-access.js";
import { DATABASE } from "../tokens.js";

type SummaryRow = {
  id: string;
  code: string;
  name: string;
  short_name: string | null;
  measures: string | null;
  description: string | null;
  version: number;
  item_count: number;
  item_min: number;
  item_max: number;
  has_bands: boolean;
  built_in: boolean;
  source_citation: string | null;
  source_url: string | null;
  licence_note: string | null;
  licence_reviewed: boolean;
};

type DetailRow = SummaryRow & {
  items: { id: string; text: string }[];
  scoring: {
    stem?: string;
    options?: { value: number; label: string }[];
    reverse?: number[];
    bands?: { min: number; max: number; label: string }[];
  };
  flag_items: { item: number; atLeast: number }[];
};

// Built-in scales (no practice) and the practice's own. Reads run as the
// caller, so RLS applies as well.
const SUMMARY_COLUMNS = `
  a.id, a.code, a.name, a.short_name, a.measures, a.description, a.version,
  jsonb_array_length(a.items) as item_count,
  coalesce((a.scoring ->> 'min')::integer, 0) as item_min,
  coalesce((a.scoring ->> 'max')::integer, 0) as item_max,
  (jsonb_typeof(a.scoring -> 'bands') = 'array' and jsonb_array_length(a.scoring -> 'bands') > 0) as has_bands,
  a.tenant_id is null as built_in,
  a.source_citation, a.source_url, a.licence_note,
  a.licence_reviewed_at is not null as licence_reviewed`;

const toSummary = (row: SummaryRow): AssessmentSummary => ({
  id: row.id,
  code: row.code,
  name: row.name,
  shortName: row.short_name ?? row.name,
  measures: row.measures,
  description: row.description,
  version: row.version,
  itemCount: row.item_count,
  minScore: row.item_count * row.item_min,
  maxScore: row.item_count * row.item_max,
  hasBands: row.has_bands === true,
  builtIn: row.built_in,
  sourceCitation: row.source_citation,
  sourceUrl: row.source_url,
  licenceNote: row.licence_note,
  licenceReviewed: row.licence_reviewed,
});

@ApiTags("assessments")
@ApiBearerAuth()
@Controller("v1/practices/:practiceId/assessments")
export class AssessmentsController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** The scales this practice can use: KashCare's library and its own. Retired versions are left out. */
  @Get()
  @ApiOkResponse({ schema: openApiSchema(assessmentLibraryResponseSchema) })
  @ApiForbiddenResponse({ schema: openApiSchema(apiErrorSchema) })
  @ApiNotFoundResponse({ schema: openApiSchema(apiErrorSchema) })
  async list(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string
  ): Promise<AssessmentLibraryResponse> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "assessment_definition", "read");
      const { rows } = await sql.query<SummaryRow>(
        `select ${SUMMARY_COLUMNS}
           from kashcare.assessments a
          where (a.tenant_id is null or a.tenant_id = $1) and a.retired_at is null
          order by a.tenant_id nulls first, coalesce(a.short_name, a.name), a.version desc`,
        [practiceId]
      );
      return { assessments: rows.map(toSummary) };
    });
  }

  /** One scale version in full: instructions, items, answer options and how it is scored. */
  @Get(":assessmentId")
  @ApiOkResponse({ schema: openApiSchema(assessmentDetailSchema) })
  @ApiForbiddenResponse({ schema: openApiSchema(apiErrorSchema) })
  @ApiNotFoundResponse({ schema: openApiSchema(apiErrorSchema) })
  async detail(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("assessmentId", new UuidPipe()) assessmentId: string
  ): Promise<AssessmentDetail> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "assessment_definition", "read");
      const { rows } = await sql.query<DetailRow>(
        `select ${SUMMARY_COLUMNS}, a.items, a.scoring, a.flag_items
           from kashcare.assessments a
          where a.id = $2 and (a.tenant_id is null or a.tenant_id = $1)`,
        [practiceId, assessmentId]
      );
      const row = rows[0];
      if (!row) throw notFound("assessment_not_found", "That assessment wasn't found.");
      return {
        ...toSummary(row),
        stem: row.scoring.stem ?? null,
        items: row.items.map((item) => ({ id: item.id, text: item.text })),
        options: (row.scoring.options ?? []).map((option) => ({ value: option.value, label: option.label })),
        reverseItems: row.scoring.reverse ?? [],
        bands: (row.scoring.bands ?? []).map((band) => ({ min: band.min, max: band.max, label: band.label })),
        flagItems: row.flag_items.map((flag) => ({ item: flag.item, atLeast: flag.atLeast })),
      };
    });
  }
}
