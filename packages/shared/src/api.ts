/**
 * The KashCare API contract: request and response shapes shared by the API
 * (apps/api) and the therapist app (apps/app). The API validates what it
 * receives with these schemas and documents what it returns with them.
 */
import { z } from "zod";

import { ROLES } from "./permissions.js";

export const roleSchema = z.enum(ROLES);
export const tenantTypeSchema = z.enum(["solo", "clinic", "campus"]);
export const clientStatusSchema = z.enum(["active", "discharged", "archived"]);
export const consentStatusSchema = z.enum(["pending", "granted", "revoked"]);

export const membershipSchema = z.object({
  practiceId: z.guid(),
  practiceName: z.string(),
  practiceType: tenantTypeSchema,
  isDemo: z.boolean(),
  roles: z.array(roleSchema),
});
export type Membership = z.infer<typeof membershipSchema>;

export const meResponseSchema = z.object({
  user: z.object({
    id: z.guid(),
    email: z.string().nullable(),
    aal: z.enum(["aal1", "aal2"]),
  }),
  /**
   * True when the user has a verified MFA factor but this session hasn't
   * completed the second step. Their practices stay hidden until it has.
   */
  mfaRequired: z.boolean(),
  memberships: z.array(membershipSchema),
});
export type MeResponse = z.infer<typeof meResponseSchema>;

export const clientListQuerySchema = z.object({
  search: z.string().trim().max(80).optional(),
  status: clientStatusSchema.optional(),
  clinicianId: z.guid().optional(),
});
export type ClientListQuery = z.infer<typeof clientListQuerySchema>;

export const clientListItemSchema = z.object({
  id: z.guid(),
  code: z.string(),
  name: z.string(),
  status: clientStatusSchema,
  clinicianId: z.guid().nullable(),
  clinicianName: z.string().nullable(),
  nextSessionAt: z.string().nullable(),
  lastSessionAt: z.string().nullable(),
  therapyConsent: consentStatusSchema.nullable(),
});
export type ClientListItem = z.infer<typeof clientListItemSchema>;

export const clientListResponseSchema = z.object({ clients: z.array(clientListItemSchema) });
export type ClientListResponse = z.infer<typeof clientListResponseSchema>;

export const healthResponseSchema = z.object({ status: z.literal("ok") });
export const readinessResponseSchema = z.object({ status: z.enum(["ok", "unavailable"]), database: z.enum(["ok", "unavailable"]) });

/** Every error the API returns has this shape. `code` is stable; `message` is for people. */
export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string().optional(),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
