import { z } from "zod";

/** OpenAPI schema for a shared Zod schema, so the docs can't drift from validation. */
export function openApiSchema(schema: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(schema, { target: "openapi-3.0", io: "output" }) as Record<string, unknown>;
}
