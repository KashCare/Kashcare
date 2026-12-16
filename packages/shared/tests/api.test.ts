import { describe, expect, it } from "vitest";

import { ROLES } from "../src/permissions.js";
import { clientListQuerySchema, meResponseSchema, roleSchema } from "../src/api.js";

describe("API contract", () => {
  it("knows every role in the permission table", () => {
    expect(roleSchema.options).toEqual([...ROLES]);
  });

  it("rejects an unknown role in a membership", () => {
    const result = meResponseSchema.safeParse({
      user: { id: "8d6f3c1e-2b7a-4c39-9a51-0f4e2d7b6a10", email: null, aal: "aal1" },
      memberships: [
        {
          practiceId: "1c2b3a4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
          practiceName: "Fictional Clinic",
          practiceType: "clinic",
          isDemo: false,
          roles: ["superuser"],
        },
      ],
    });
    expect(result.success).toBe(false);
  });

  it("limits client search and checks ids", () => {
    expect(clientListQuerySchema.safeParse({ search: "x".repeat(81) }).success).toBe(false);
    expect(clientListQuerySchema.safeParse({ clinicianId: "not-a-uuid" }).success).toBe(false);
    expect(clientListQuerySchema.parse({ search: "  asha  " })).toEqual({ search: "asha" });
  });
});
