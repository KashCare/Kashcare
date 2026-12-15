import { describe, expect, it } from "vitest";
import { answersSchema, dapSchema, emptyNote, goalSchema, goalUpdateSchema, hasText, readNote, soapSchema } from "@/app/lib/validation/notes";
import { issuesToFieldErrors } from "@/app/lib/validation/clients";

const GOAL = "00000000-0000-4000-8000-000000000801";

describe("session note content", () => {
  it("fills in missing sections and keeps only known keys", () => {
    const parsed = soapSchema.parse({ subjective: "Fictional", extra: "<script>" });
    expect(parsed).toEqual({ subjective: "Fictional", objective: "", assessment: "", plan: "", goalIds: [] });
  });

  it("rejects goal links that aren't ids", () => {
    expect(dapSchema.safeParse({ data: "x", goalIds: ["not-an-id"] }).success).toBe(false);
    expect(dapSchema.safeParse({ data: "x", goalIds: [GOAL] }).success).toBe(true);
  });

  it("treats a note with only spaces as empty", () => {
    expect(hasText(emptyNote("soap"))).toBe(false);
    expect(hasText({ ...emptyNote("dap"), plan: "   " } as never)).toBe(false);
    expect(hasText({ text: "Fictional", goalIds: [] })).toBe(true);
    // Linked goals alone don't count as writing.
    expect(hasText({ text: "", goalIds: [GOAL] })).toBe(false);
  });

  it("reads stored notes defensively", () => {
    expect(readNote("free_form", null)).toEqual({ text: "", goalIds: [] });
    expect(readNote("soap", { subjective: 7, plan: "Fictional", goalIds: [GOAL, "bad", 3] })).toEqual({
      subjective: "",
      objective: "",
      assessment: "",
      plan: "Fictional",
      goalIds: [GOAL],
    });
  });
});

describe("treatment goals", () => {
  it("needs a short description and accepts blank optional fields", () => {
    expect(issuesToFieldErrors(goalSchema.safeParse({ description: "ab" }).error!)).toEqual({ description: "Describe the goal in a few words." });
    expect(goalSchema.parse({ description: "Sleep 6 hours", interventions: "", targetDate: "" })).toEqual({ description: "Sleep 6 hours", interventions: null, targetDate: null });
  });

  it("keeps progress between 0 and 100 and the status to known values", () => {
    const base = { description: "Sleep 6 hours", status: "active" };
    expect(goalUpdateSchema.parse({ ...base, progress: "45" }).progress).toBe(45);
    expect(issuesToFieldErrors(goalUpdateSchema.safeParse({ ...base, progress: "120" }).error!)).toEqual({ progress: "Progress can't be above 100%." });
    expect(issuesToFieldErrors(goalUpdateSchema.safeParse({ ...base, status: "done", progress: 1 }).error!)).toEqual({ status: "Choose a status." });
  });
});

describe("assessment answers", () => {
  const phq9 = answersSchema(9, 3);
  it("needs every item answered within the scale's range", () => {
    expect(phq9.safeParse([1, 1, 1, 1, 1, 1, 1, 1, null]).error?.issues[0].message).toBe("Answer every question before saving.");
    expect(phq9.safeParse([1, 1, 1]).success).toBe(false);
    expect(phq9.safeParse([0, 0, 0, 0, 0, 0, 0, 0, 4]).success).toBe(false);
    expect(phq9.parse([0, 1, 2, 3, 0, 1, 2, 3, 0])).toHaveLength(9);
  });
});
