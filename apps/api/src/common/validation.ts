import { type PipeTransform } from "@nestjs/common";
import type { z } from "zod";

import { badRequest } from "./api-error.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Validates a route parameter as a UUID. */
export class UuidPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (typeof value !== "string" || !UUID.test(value)) throw badRequest("invalid_id", "That id isn't valid.");
    return value.toLowerCase();
  }
}

/**
 * Validates input with a shared Zod schema. Field names are reported, the
 * submitted values never are.
 */
export class ZodPipe<S extends z.ZodType> implements PipeTransform<unknown, z.infer<S>> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.infer<S> {
    const parsed = this.schema.safeParse(value ?? {});
    if (!parsed.success) {
      const fields = [...new Set(parsed.error.issues.map((issue) => issue.path.join(".") || "input"))].join(", ");
      throw badRequest("invalid_request", `Check these fields: ${fields}.`);
    }
    return parsed.data;
  }
}
