import { z } from "zod";
import type { DapContent, FreeFormContent, NoteContent, SessionNoteTemplate, SoapContent } from "../practice-types";

/** Session notes, treatment plans and assessment answers: shared by forms and server actions. */

const section = z.string().max(20_000, "Keep each section under 20,000 characters.").default("");
const goalIds = z.array(z.uuid()).max(50).default([]);

export const soapSchema = z.object({ subjective: section, objective: section, assessment: section, plan: section, goalIds }) satisfies z.ZodType<SoapContent, unknown>;
export const dapSchema = z.object({ data: section, assessment: section, plan: section, goalIds }) satisfies z.ZodType<DapContent, unknown>;
export const freeFormSchema = z.object({ text: section, goalIds }) satisfies z.ZodType<FreeFormContent, unknown>;

export const NOTE_SCHEMAS = { soap: soapSchema, dap: dapSchema, free_form: freeFormSchema } as const;

export const NOTE_SECTIONS: Record<SessionNoteTemplate, { key: string; label: string; hint: string }[]> = {
  soap: [
    { key: "subjective", label: "Subjective", hint: "What the client reported, in their words where useful." },
    { key: "objective", label: "Objective", hint: "What you observed: presentation, affect, behaviour." },
    { key: "assessment", label: "Assessment", hint: "Your clinical impressions and progress." },
    { key: "plan", label: "Plan", hint: "Next steps, homework, next session." },
  ],
  dap: [
    { key: "data", label: "Data", hint: "What was said and observed in the session." },
    { key: "assessment", label: "Assessment", hint: "Your interpretation and progress." },
    { key: "plan", label: "Plan", hint: "Next steps and follow-up." },
  ],
  free_form: [{ key: "text", label: "Note", hint: "" }],
};

export function emptyNote(template: SessionNoteTemplate): NoteContent {
  return NOTE_SCHEMAS[template].parse({});
}

/** Reads stored note JSON defensively into the template's shape. */
export function readNote(template: SessionNoteTemplate, content: unknown): NoteContent {
  const value = content && typeof content === "object" ? (content as Record<string, unknown>) : {};
  const clean = Object.fromEntries(
    NOTE_SECTIONS[template].map(({ key }) => [key, typeof value[key] === "string" ? value[key] : ""])
  );
  const ids = Array.isArray(value.goalIds) ? value.goalIds.filter((id): id is string => typeof id === "string" && z.uuid().safeParse(id).success) : [];
  return { ...clean, goalIds: ids } as NoteContent;
}

export const hasText = (content: NoteContent) =>
  Object.entries(content).some(([key, value]) => key !== "goalIds" && typeof value === "string" && value.trim() !== "");

export const sessionTemplate = z.enum(["soap", "dap", "free_form"]);

const optionalDate = z
  .string()
  .trim()
  .optional()
  .transform((value) => value || null)
  .refine((value) => value === null || /^\d{4}-\d{2}-\d{2}$/.test(value), "Use the date picker or YYYY-MM-DD.");

export const goalSchema = z.object({
  description: z.string().trim().min(3, "Describe the goal in a few words.").max(500, "Keep the goal under 500 characters."),
  interventions: z.string().trim().max(2000, "Keep this under 2,000 characters.").optional().transform((value) => value || null),
  targetDate: optionalDate,
});

export const goalUpdateSchema = goalSchema.extend({
  status: z.enum(["active", "achieved", "revised", "discontinued"], { error: "Choose a status." }),
  progress: z.coerce.number({ error: "Progress must be a number." }).int().min(0, "Progress can't be below 0%.").max(100, "Progress can't be above 100%."),
});

export const reviewDateSchema = optionalDate;

/** Answers in item order. The database checks each against the scale's range again. */
export function answersSchema(itemCount: number, max: number) {
  return z
    .array(z.number().int().min(0).max(max).nullable())
    .length(itemCount)
    .refine((answers) => answers.every((a) => a !== null), "Answer every question before saving.")
    .transform((answers) => answers as number[]);
}
