import { Controller, Get, Inject, Param, Query } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiQuery,
  ApiTags,
} from "@nestjs/swagger";
import {
  apiErrorSchema,
  clientListQuerySchema,
  clientListResponseSchema,
  clientStatusSchema,
  type ClientListItem,
  type ClientListQuery,
  type ClientListResponse,
} from "@kashcare/shared";

import { CurrentUser } from "../auth/auth.guard.js";
import { openApiSchema } from "../common/openapi.js";
import { UuidPipe, ZodPipe } from "../common/validation.js";
import type { Database, Identity } from "../db/database.js";
import { requirePermission } from "../practices/practice-access.js";
import { DATABASE } from "../tokens.js";

type ClientRow = {
  id: string;
  client_code: string;
  display_name: string;
  status: ClientListItem["status"];
  primary_clinician_id: string | null;
  primary_clinician_name: string | null;
  next_session_at: Date | string | null;
  last_session_at: Date | string | null;
  therapy_consent: ClientListItem["therapyConsent"];
};

const iso = (value: Date | string | null) => (value === null ? null : new Date(value).toISOString());

@ApiTags("clients")
@ApiBearerAuth()
@Controller("v1/practices/:practiceId/clients")
export class ClientsController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /**
   * The practice's client list. Clinicians see their care-team clients only;
   * the database decides that through RLS, as it does for the web app.
   */
  @Get()
  @ApiQuery({ name: "search", required: false })
  @ApiQuery({ name: "status", required: false, enum: clientStatusSchema.options })
  @ApiQuery({ name: "clinicianId", required: false })
  @ApiOkResponse({ schema: openApiSchema(clientListResponseSchema) })
  @ApiForbiddenResponse({ schema: openApiSchema(apiErrorSchema) })
  @ApiNotFoundResponse({ schema: openApiSchema(apiErrorSchema) })
  async list(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Query(new ZodPipe(clientListQuerySchema)) query: ClientListQuery
  ): Promise<ClientListResponse> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "client", "read");
      const { rows } = await sql.query<ClientRow>(
        `select id, client_code, display_name, status::text as status, primary_clinician_id,
                primary_clinician_name, next_session_at, last_session_at, therapy_consent::text as therapy_consent
           from kashcare.list_clients(p_tenant => $1, p_search => $2, p_status => $3::kashcare.client_status, p_clinician => $4)`,
        [practiceId, query.search || null, query.status ?? null, query.clinicianId ?? null]
      );
      return {
        clients: rows.map((row) => ({
          id: row.id,
          code: row.client_code,
          name: row.display_name,
          status: row.status,
          clinicianId: row.primary_clinician_id,
          clinicianName: row.primary_clinician_name,
          nextSessionAt: iso(row.next_session_at),
          lastSessionAt: iso(row.last_session_at),
          therapyConsent: row.therapy_consent,
        })),
      };
    });
  }
}
