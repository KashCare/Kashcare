import { Controller, Get, Inject } from "@nestjs/common";
import { ApiBearerAuth, ApiOkResponse, ApiTags, ApiUnauthorizedResponse } from "@nestjs/swagger";
import { apiErrorSchema, meResponseSchema, type MeResponse } from "@kashcare/shared";

import { CurrentUser } from "../auth/auth.guard.js";
import { openApiSchema } from "../common/openapi.js";
import type { Database, Identity } from "../db/database.js";
import { listMemberships, mfaRequired } from "../practices/practice-access.js";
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
    return this.db.asUser(identity, async (sql) => {
      const user = { id: identity.userId, email: identity.email, aal: identity.aal };
      if (await mfaRequired(sql)) return { user, mfaRequired: true, memberships: [] };
      return { user, mfaRequired: false, memberships: await listMemberships(sql, identity) };
    });
  }
}
