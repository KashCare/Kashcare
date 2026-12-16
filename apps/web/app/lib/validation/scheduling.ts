import { z } from "zod";
import { DATE_RE, TIME_RE, toMinutes } from "@/app/lib/schedule";

/**
 * Form validation for scheduling and booking. The database checks the same
 * rules again (and the ones that need data: clashes, care team, slots).
 */

const uuid = z.uuid({ error: "Choose an option from the list." });
const date = z.string().regex(DATE_RE, { error: "Choose a date." });
const time = z.string().regex(TIME_RE, { error: "Choose a time." });
export const modeSchema = z.enum(["in_person", "video", "phone"], { error: "Choose how the session happens." });

export const scheduleSchema = z
  .object({
    clinicianId: uuid,
    clientIds: z.array(uuid).min(1, { error: "Choose a client." }).max(12, { error: "A group can have at most 12 clients." }),
    kind: z.enum(["individual", "group"]),
    date,
    time,
    minutes: z.coerce.number().int().min(15, { error: "At least 15 minutes." }).max(240, { error: "At most 4 hours." }),
    mode: modeSchema,
    repeat: z.enum(["none", "weekly", "fortnightly"]),
    count: z.coerce.number().int().min(1).max(26, { error: "Book at most 26 sessions at a time." }),
    waitlistId: uuid.optional(),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "individual" && v.clientIds.length !== 1) ctx.addIssue({ code: "custom", path: ["clientIds"], message: "Choose one client." });
    if (v.kind === "group" && v.clientIds.length < 2) ctx.addIssue({ code: "custom", path: ["clientIds"], message: "Choose at least two clients for a group." });
    if (v.repeat !== "none" && v.count < 2) ctx.addIssue({ code: "custom", path: ["count"], message: "A series needs at least 2 sessions." });
  })
  .transform((v) => ({ ...v, count: v.repeat === "none" ? 1 : v.count }));

export const rescheduleSchema = z.object({
  date,
  time,
  minutes: z.coerce.number().int().min(15).max(240),
  reason: z.string().trim().max(500).optional(),
});

export const cancelSchema = z.object({
  reason: z.string().trim().min(3, { error: "Please give a reason." }).max(500),
  following: z.boolean(),
});

export const availabilitySchema = z
  .array(
    z.object({
      weekday: z.number().int().min(1).max(7),
      start: time,
      end: time,
      modes: z.array(modeSchema).min(1, { error: "Choose at least one way to meet." }),
    })
  )
  .max(50)
  .superRefine((rules, ctx) => {
    rules.forEach((rule, i) => {
      if (toMinutes(rule.end) <= toMinutes(rule.start)) ctx.addIssue({ code: "custom", path: [i, "end"], message: "End after the start time." });
      const clash = rules.findIndex(
        (other, j) => j < i && other.weekday === rule.weekday && toMinutes(other.start) < toMinutes(rule.end) && toMinutes(rule.start) < toMinutes(other.end)
      );
      if (clash >= 0) ctx.addIssue({ code: "custom", path: [i, "start"], message: "Overlaps another block on the same day." });
    });
  });

export const timeOffSchema = z
  .object({ from: date, to: date, label: z.string().trim().max(80).optional() })
  .refine((v) => v.to >= v.from, { path: ["to"], message: "End on or after the first day." });

const SLUG = /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/;
export const bookingPageSchema = z.object({
  enabled: z.boolean(),
  slug: z.string().trim().toLowerCase().regex(SLUG, { error: "Use 3–60 lowercase letters, numbers and hyphens." }).optional(),
  intro: z.string().trim().max(600, { error: "Keep it under 600 characters." }),
  sessionMinutes: z.coerce.number().int().min(15).max(240),
  bufferMinutes: z.coerce.number().int().min(0).max(120),
  modes: z.array(modeSchema).min(1, { error: "Offer at least one way to meet." }),
  minNoticeHours: z.coerce.number().int().min(0).max(336),
  maxDaysAhead: z.coerce.number().int().min(1).max(120),
});

/** The public booking form. Messages are keys into the booking translations. */
export const bookingRequestSchema = z.object({
  slot: z.iso.datetime({ offset: true, error: "slot" }),
  mode: modeSchema.catch("in_person"),
  name: z.string().trim().min(2, { error: "name" }).max(120, { error: "name" }),
  phone: z
    .string()
    .transform((value) => value.replace(/[^0-9+]/g, ""))
    .pipe(z.string().regex(/^\+?[0-9]{8,15}$/, { error: "phone" })),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .transform((value) => value || null)
    .pipe(z.email({ error: "email" }).nullable()),
  forWhom: z.enum(["self", "child", "other"]).catch("self"),
  agree: z.literal(true, { error: "agree" }),
});

export const waitlistSchema = z.object({
  clientId: uuid,
  clinicianId: uuid.optional(),
  preferredDays: z.array(z.coerce.number().int().min(1).max(7)).max(7),
  preferredTimes: z.enum(["any", "morning", "afternoon", "evening"]),
  mode: modeSchema.optional(),
  note: z.string().trim().max(200, { error: "Keep it under 200 characters." }).optional(),
});
