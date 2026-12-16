import { z } from "zod";

/** Shared by the onboarding form (inline errors) and its server action. */

export const PRACTICE_TYPES = [
  { value: "solo", label: "Individual practitioner", hint: "Just you, seeing your own clients." },
  { value: "clinic", label: "Clinic or group practice", hint: "Several therapists, often with front-desk staff." },
  { value: "campus", label: "School, college or university", hint: "A counselling centre on a campus." },
] as const;

export const LANGUAGES = [
  { code: "en", label: "English" },
  { code: "hi", label: "Hindi" },
  { code: "ur", label: "Urdu" },
  { code: "ks", label: "Kashmiri" },
  { code: "pa", label: "Punjabi" },
  { code: "bn", label: "Bengali" },
  { code: "mr", label: "Marathi" },
  { code: "ta", label: "Tamil" },
  { code: "te", label: "Telugu" },
] as const;

export const SESSION_LENGTHS = [30, 45, 50, 60, 90] as const;

const languageCodes = LANGUAGES.map((l) => l.code) as [string, ...string[]];

export const practiceDetailsSchema = z.object({
  type: z.enum(["solo", "clinic", "campus"], { error: "Choose the kind of practice." }),
  name: z.string().trim().min(2, "Enter at least 2 characters.").max(120, "Keep it under 120 characters."),
  fullName: z.string().trim().min(2, "Enter your name.").max(120, "Keep it under 120 characters."),
  city: z.string().trim().max(80, "Keep it under 80 characters.").optional().or(z.literal("")),
});

export const practiceSettingsSchema = z.object({
  languages: z.array(z.enum(languageCodes)).min(1, "Choose at least one language."),
  sessionMinutes: z.coerce
    .number({ error: "Enter a number of minutes." })
    .int("Use whole minutes.")
    .min(15, "Sessions must be at least 15 minutes.")
    .max(240, "Sessions can be at most 240 minutes."),
  feeRupees: z.coerce
    .number({ error: "Enter an amount in rupees." })
    .min(0, "The fee can't be negative.")
    .max(1_000_000, "That fee looks too high."),
  seesClients: z.boolean(),
});

export const practiceSetupSchema = practiceDetailsSchema.and(practiceSettingsSchema);
export type PracticeSetup = z.infer<typeof practiceSetupSchema>;

export type FieldErrors = Partial<Record<string, string>>;

export function fieldErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

export function rupeesToPaise(rupees: number) {
  return Math.round(rupees * 100);
}
