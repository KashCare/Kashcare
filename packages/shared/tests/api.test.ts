import { describe, expect, it } from "vitest";

import { ROLES } from "../src/permissions.js";
import {
  ageingBucket,
  clientListQuerySchema,
  meResponseSchema,
  mockGatewayPayRequestSchema,
  refundRequestSchema,
  reportRangeQuerySchema,
  roleSchema,
  startCheckoutRequestSchema,
} from "../src/api.js";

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

describe("billing, part 2", () => {
  it("puts outstanding invoices in ageing buckets by days past due", () => {
    expect([-5, 0, 1, 30, 31, 60, 61, 90, 91, 400].map(ageingBucket)).toEqual([
      "current", "current", "1-30", "1-30", "31-60", "31-60", "61-90", "61-90", "90+", "90+",
    ]);
  });

  it("takes only a well-formed mock order and an online method at checkout", () => {
    expect(mockGatewayPayRequestSchema.safeParse({ orderId: `order_${"a".repeat(24)}`, outcome: "success" }).success).toBe(true);
    expect(mockGatewayPayRequestSchema.safeParse({ orderId: "order_x", outcome: "success" }).success).toBe(false);
    expect(startCheckoutRequestSchema.safeParse({ token: "a".repeat(64), method: "cash" }).success).toBe(false);
    expect(reportRangeQuerySchema.safeParse({ from: "2026-12-31", to: "2026-12-01" }).success).toBe(false);
    expect(refundRequestSchema.safeParse({ amountPaise: 100, reason: "ok" }).success).toBe(false);
  });
});
