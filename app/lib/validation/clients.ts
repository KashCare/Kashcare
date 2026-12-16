import { z } from "zod";
import type { IntakeContent } from "../practice-types";

/** Client, guardian, episode and intake forms: shared by the forms and their server actions. */

const optionalText = (max: number, label = "This") =>
  z.string().trim().max(max, `${label} must be ${max} characters or fewer.`).optional().transform((value) => value || null);

const phone = z
  .string()
  .trim()
  .optional()
  .transform((value) => value || null)
  .refine((value) => value === null || /^\+?[0-9][0-9\s-]{6,18}$/.test(value), "Enter a phone number with 7 to 15 digits.");

const email = z
  .string()
  .trim()
  .toLowerCase()
  .optional()
  .transform((value) => value || null)
  .refine((value) => value === null || z.email().safeParse(value).success, "Enter a valid email address.");

export const clientSchema = z
  .object({
    firstName: z.string().trim().min(1, "Enter the client's first name.").max(80, "Keep it under 80 characters."),
    lastName: optionalText(80, "Last name"),
    preferredName: optionalText(80, "Preferred name"),
    dateOfBirth: z
      .string()
      .trim()
      .optional()
      .transform((value) => value || null)
      .refine((value) => value === null || /^\d{4}-\d{2}-\d{2}$/.test(value), "Use the date picker or YYYY-MM-DD.")
      .refine((value) => value === null || (value > "1900-01-01" && value <= new Date().toISOString().slice(0, 10)), "Date of birth can't be in the future."),
    gender: optionalText(40, "Gender"),
    phone,
    email,
    preferredLanguage: optionalText(40, "Language"),
    referralSource: optionalText(120, "Referral source"),
    emergencyContactName: optionalText(120, "Name"),
    emergencyContactPhone: phone,
    emergencyContactRelation: optionalText(60, "Relationship"),
    primaryClinicianId: z
      .string()
      .optional()
      .transform((value) => value || null)
      .refine((value) => value === null || z.uuid().safeParse(value).success, "Choose a clinician from the list."),
  })
  .superRefine((value, ctx) => {
    const anyEmergency = value.emergencyContactName || value.emergencyContactPhone || value.emergencyContactRelation;
    if (anyEmergency && !value.emergencyContactName) {
      ctx.addIssue({ code: "custom", path: ["emergencyContactName"], message: "Add the emergency contact's name." });
    }
    if (anyEmergency && !value.emergencyContactPhone) {
      ctx.addIssue({ code: "custom", path: ["emergencyContactPhone"], message: "Add a phone number for the emergency contact." });
    }
  });

export type ClientInput = z.infer<typeof clientSchema>;

export const guardianSchema = z.object({
  fullName: z.string().trim().min(2, "Enter the guardian's name.").max(120, "Keep it under 120 characters."),
  relationship: z.string().trim().min(1, "Say how they're related, e.g. Mother.").max(60, "Keep it under 60 characters."),
  phone,
  email,
  hasLegalAuthority: z.boolean(),
});

export const reasonSchema = z.string().trim().min(3, "Please give a short reason.").max(500, "Keep it under 500 characters.");
export const dischargeSummarySchema = z
  .string()
  .trim()
  .min(10, "Write a short discharge summary (at least 10 characters).")
  .max(10_000, "Keep the summary under 10,000 characters.");

export const episodeSchema = z.object({
  startDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a start date."),
  presentingConcern: optionalText(2000, "Presenting concern"),
});

const text = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters.`).default("");

export const intakeSchema = z.object({
  presentingConcerns: z.string().trim().min(1, "Describe the presenting concerns.").max(5000, "Keep this under 5,000 characters."),
  onset: text(2000),
  psychiatricHistory: text(5000),
  medicalHistory: text(5000),
  familyHistory: text(5000),
  socialHistory: text(5000),
  risk: z.object({
    suicidalThoughts: z.enum(["none", "passive", "active", "not_asked"]),
    planOrIntent: z.enum(["no", "yes", "not_asked"]),
    pastAttempts: z.enum(["no", "yes", "unknown"]),
    selfHarm: z.enum(["none", "past", "current", "not_asked"]),
    riskToOthers: z.enum(["no", "yes", "not_asked"]),
    safeguardingConcern: z.enum(["no", "yes"]),
    clinicianJudgement: z.enum(["not_assessed", "low", "moderate", "high"]),
    safetyPlanDiscussed: z.enum(["no", "yes", "not_applicable"]),
    notes: text(5000),
  }),
}) satisfies z.ZodType<IntakeContent, unknown>;

export const EMPTY_INTAKE: IntakeContent = {
  presentingConcerns: "",
  onset: "",
  psychiatricHistory: "",
  medicalHistory: "",
  familyHistory: "",
  socialHistory: "",
  risk: {
    suicidalThoughts: "not_asked",
    planOrIntent: "not_asked",
    pastAttempts: "unknown",
    selfHarm: "not_asked",
    riskToOthers: "not_asked",
    safeguardingConcern: "no",
    clinicianJudgement: "not_assessed",
    safetyPlanDiscussed: "not_applicable",
    notes: "",
  },
};

/** Reads an intake note's stored JSON defensively (older or partial drafts). */
export function readIntake(content: unknown): IntakeContent {
  const value = (content && typeof content === "object" ? content : {}) as Partial<IntakeContent>;
  return {
    ...EMPTY_INTAKE,
    ...Object.fromEntries(Object.entries(value).filter(([key, v]) => key !== "risk" && typeof v === "string")),
    risk: { ...EMPTY_INTAKE.risk, ...(value.risk && typeof value.risk === "object" ? value.risk : {}) },
  } as IntakeContent;
}

export function issuesToFieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "form";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

export const consentSchema = z
  .object({
    type: z.enum(["therapy", "data_processing", "information_sharing", "telehealth"], { error: "Choose what the consent is for." }),
    status: z.enum(["granted", "pending"]),
    method: z.enum(["in_person_signature", "electronic", "verbal_recorded"]).optional(),
    givenBy: z.enum(["client", "guardian"]),
    guardianId: z.string().optional().transform((value) => value || null),
    acknowledged: z.boolean(),
    language: z.enum(["en", "hi"]).default("en"),
  })
  .superRefine((value, ctx) => {
    if (value.status === "granted" && !value.method) ctx.addIssue({ code: "custom", path: ["method"], message: "Say how consent was given." });
    if (value.status === "granted" && !value.acknowledged)
      ctx.addIssue({ code: "custom", path: ["acknowledged"], message: "Confirm the wording was explained and agreed to." });
    if (value.givenBy === "guardian" && !value.guardianId) ctx.addIssue({ code: "custom", path: ["guardianId"], message: "Choose the guardian who gave consent." });
    if (value.guardianId !== null && !z.uuid().safeParse(value.guardianId).success)
      ctx.addIssue({ code: "custom", path: ["guardianId"], message: "Choose a guardian from the list." });
  });
