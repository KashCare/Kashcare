import { Controller, Get, Inject, Res } from "@nestjs/common";
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from "@nestjs/swagger";
import { healthResponseSchema, readinessResponseSchema } from "@kashcare/shared";
import type { Response } from "express";

import { Public } from "../auth/auth.guard.js";
import { log } from "../common/log.js";
import { openApiSchema } from "../common/openapi.js";
import type { Database } from "../db/database.js";
import { DATABASE } from "../tokens.js";

@ApiTags("health")
@Controller("health")
export class HealthController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Liveness: the process is up. Touches nothing else. */
  @Public()
  @Get()
  @ApiOkResponse({ schema: openApiSchema(healthResponseSchema) })
  live() {
    return { status: "ok" as const };
  }

  /** Readiness: the database is reachable. Reads no data. */
  @Public()
  @Get("ready")
  @ApiOkResponse({ schema: openApiSchema(readinessResponseSchema) })
  @ApiServiceUnavailableResponse({ schema: openApiSchema(readinessResponseSchema) })
  async ready(@Res({ passthrough: true }) res: Response) {
    try {
      await this.db.ping();
      return { status: "ok" as const, database: "ok" as const };
    } catch (error) {
      log.warn("health.database_unavailable", { code: (error as { code?: string }).code ?? "unknown" });
      res.status(503);
      return { status: "unavailable" as const, database: "unavailable" as const };
    }
  }
}
