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
  clientDetailResponseSchema,
  clientListQuerySchema,
  clientListResponseSchema,
  clientStatusSchema,
  type ClientDetailResponse,
  type ClientEpisode,
  type ClientListItem,
  type ClientListQuery,
  type ClientListResponse,
} from "@kashcare/shared";

import { CurrentUser } from "../auth/auth.guard.js";
import { notFound } from "../common/api-error.js";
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

type ClientProfileRow = {
  id: string;
  client_code: string;
  display_name: string;
  status: ClientListItem["status"];
  clinician_name: string | null;
};

type EpisodeRow = {
  id: string;
  status: ClientEpisode["status"];
  start_date: Date | string;
  end_date: Date | string | null;
  primary_clinician_name: string | null;
  can_open: boolean;
};

const iso = (value: Date | string | null) => (value === null ? null : new Date(value).toISOString());
// Postgres dates arrive as local-midnight Date objects from pg; keep them as calendar dates.
const isoDate = (value: Date | string | null) => {
  if (value === null) return null;
  if (typeof value === "string") return value.slice(0, 10);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
};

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

  /**
   * One client: who they are in the practice and their episodes. Only the
   * fields the app shows are returned; the read is logged by the database.
   */
  @Get(":clientId")
  @ApiOkResponse({ schema: openApiSchema(clientDetailResponseSchema) })
  @ApiForbiddenResponse({ schema: openApiSchema(apiErrorSchema) })
  @ApiNotFoundResponse({ schema: openApiSchema(apiErrorSchema) })
  async detail(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("clientId", new UuidPipe()) clientId: string
  ): Promise<ClientDetailResponse> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "client", "read");
      // The client must be in this practice before the (logged) profile read.
      const inPractice = await sql.query("select 1 from kashcare.clients where id = $1 and tenant_id = $2", [clientId, practiceId]);
      if (inPractice.rows.length === 0) throw notFound("client_not_found", "That client wasn't found.");

      const { rows } = await sql.query<ClientProfileRow>(
        `select c.id, c.client_code, c.status::text as status,
                btrim(concat_ws(' ', coalesce(nullif(btrim(c.preferred_name), ''), c.first_name), c.last_name)) as display_name,
                p.full_name as clinician_name
           from kashcare.read_client_profile($1) c
           left join kashcare.profiles p on p.id = c.primary_clinician_id`,
        [clientId]
      );
      const client = rows[0];
      if (!client) throw notFound("client_not_found", "That client wasn't found.");
      const episodes = await sql.query<EpisodeRow>(
        `select id, status::text as status, start_date, end_date, primary_clinician_name, can_open
           from kashcare.client_episode_summaries($1)`,
        [clientId]
      );
      return {
        client: {
          id: client.id,
          code: client.client_code,
          name: client.display_name,
          status: client.status,
          clinicianName: client.clinician_name,
        },
        episodes: episodes.rows.map((row) => ({
          id: row.id,
          status: row.status,
          startDate: isoDate(row.start_date) ?? "",
          endDate: isoDate(row.end_date),
          clinicianName: row.primary_clinician_name,
          canOpen: row.can_open,
        })),
      };
    });
  }
}
