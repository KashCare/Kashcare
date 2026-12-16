import { Controller, Get, Inject } from "@nestjs/common";
import { ApiBearerAuth, ApiOkResponse, ApiTags, ApiUnauthorizedResponse } from "@nestjs/swagger";
import { apiErrorSchema, meResponseSchema, type MeResponse } from "@kashcare/shared";

import { CurrentUser } from "../auth/auth.guard.js";
import { openApiSchema } from "../common/openapi.js";
import type { Database, Identity } from "../db/database.js";
import { listMemberships } from "../practices/practice-access.js";
import { DATABASE } from "../tokens.js";

@ApiTags("me")
@ApiBearerAuth()
@Controller("v1/me")
export class MeController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Who the caller is and which practices they work in. */
  @Get()
  @ApiOkResponse({ schema: openApiSchema(meResponseSchema) })
  @ApiUnauthorizedResponse({ schema: openApiSchema(apiErrorSchema) })
  async me(@CurrentUser() identity: Identity): Promise<MeResponse> {
    const memberships = await this.db.asUser(identity, (sql) => listMemberships(sql, identity));
    return { user: { id: identity.userId, email: identity.email, aal: identity.aal }, memberships };
  }
}
