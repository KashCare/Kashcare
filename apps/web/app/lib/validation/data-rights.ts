import { z } from "zod";

/** DPDP data rights: shared by the forms and their server actions. */

const optional = (max: number, label: string) =>
  z.string().trim().max(max, `${label} must be ${max} characters or fewer.`).optional().transform((value) => value || null);

export const privacySettingsSchema = z.object({
  officer: optional(120, "Name").refine((v) => v === null || v.length >= 2, "Enter the officer's name."),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .optional()
    .transform((value) => value || null)
    .refine((value) => value === null || z.email().safeParse(value).success, "Enter a valid email address."),
  phone: z
    .string()
    .optional()
    .transform((value) => (value ?? "").replace(/[\s-]/g, "") || null)
    .refine((value) => value === null || /^\+?[0-9]{8,15}$/.test(value), "Enter a phone number with 8 to 15 digits."),
  retentionYears: z.coerce
    .number({ error: "Enter a number of years." })
    .int("Use whole years.")
    .min(1, "Keep records for at least 1 year.")
    .max(30, "30 years is the most this setting allows."),
});
export type PrivacySettingsInput = z.infer<typeof privacySettingsSchema>;

const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

export const dataRequestSchema = z
  .object({
    kind: z.enum(["access", "correction", "erasure", "grievance"], { error: "Choose what was asked for." }),
    clientId: z
      .string()
      .optional()
      .transform((value) => value || null)
      .refine((value) => value === null || z.uuid().safeParse(value).success, "Choose a client from the list."),
    receivedVia: z.enum(["in_person", "phone", "email", "letter", "other"], { error: "Say how the request arrived." }),
    receivedOn: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the date it arrived.")
      .refine((value) => value <= today(), "The date can't be in the future."),
    requesterName: z.string().trim().min(2, "Enter who made the request.").max(120, "Keep it under 120 characters."),
    requesterRelation: z.enum(["self", "guardian", "nominee", "other"]).default("self"),
    contact: optional(200, "Contact"),
    summary: z.string().trim().min(3, "Say briefly what was asked.").max(1000, "Keep it under 1,000 characters."),
  })
  .superRefine((value, ctx) => {
    if (value.kind !== "grievance" && !value.clientId) ctx.addIssue({ code: "custom", path: ["clientId"], message: "Choose the client this request is about." });
  });
export type DataRequestInput = z.infer<typeof dataRequestSchema>;

export const closeRequestSchema = z.object({
  status: z.enum(["completed", "declined"]),
  outcome: z.string().trim().min(3, "Say what was done, or why it was declined.").max(1000, "Keep it under 1,000 characters."),
});

export const exportReasonSchema = z.string().trim().min(3, "Say why you're exporting, for example the request reference.").max(500, "Keep it under 500 characters.");
