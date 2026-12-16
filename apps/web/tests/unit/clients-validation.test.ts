import { describe, expect, it } from "vitest";
import {
  clientSchema,
  dischargeSummarySchema,
  EMPTY_INTAKE,
  episodeSchema,
  guardianSchema,
  intakeSchema,
  issuesToFieldErrors,
  readIntake,
  reasonSchema,
} from "@/app/lib/validation/clients";

describe("client form validation", () => {
  it("needs only a first name, and turns blank optional fields into null", () => {
    const result = clientSchema.safeParse({ firstName: "  Asha ", lastName: "", email: "", phone: " ", primaryClinicianId: "" });
    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({ firstName: "Asha", lastName: null, email: null, phone: null, primaryClinicianId: null });
  });

  it("explains each problem in plain words", () => {
    const result = clientSchema.safeParse({
      firstName: "",
      email: "not-an-email",
      phone: "12",
      dateOfBirth: "2999-01-01",
      primaryClinicianId: "someone",
    });
    expect(result.success).toBe(false);
    expect(issuesToFieldErrors(result.error!)).toEqual({
      firstName: "Enter the client's first name.",
      email: "Enter a valid email address.",
      phone: "Enter a phone number with 7 to 15 digits.",
      dateOfBirth: "Date of birth can't be in the future.",
      primaryClinicianId: "Choose a clinician from the list.",
    });
  });

  it("lower-cases email and accepts Indian phone formats", () => {
    const result = clientSchema.safeParse({ firstName: "A", email: " Asha@Example.COM ", phone: "+91 98765-43210" });
    expect(result.data).toMatchObject({ email: "asha@example.com", phone: "+91 98765-43210" });
  });

  it("asks for a name and phone once any emergency contact detail is given", () => {
    const result = clientSchema.safeParse({ firstName: "A", emergencyContactRelation: "Sister" });
    expect(issuesToFieldErrors(result.error!)).toEqual({
      emergencyContactName: "Add the emergency contact's name.",
      emergencyContactPhone: "Add a phone number for the emergency contact.",
    });
    expect(clientSchema.safeParse({ firstName: "A", emergencyContactName: "B", emergencyContactPhone: "9876543210" }).success).toBe(true);
  });
});

describe("guardian, reason and episode validation", () => {
  it("requires a guardian's name and relationship", () => {
    const result = guardianSchema.safeParse({ fullName: "", relationship: "", hasLegalAuthority: true });
    expect(Object.keys(issuesToFieldErrors(result.error!))).toEqual(["fullName", "relationship"]);
  });

  it("requires a short reason for lifecycle changes", () => {
    expect(reasonSchema.safeParse("  ").success).toBe(false);
    expect(reasonSchema.safeParse("Moved city").success).toBe(true);
    expect(reasonSchema.safeParse("x".repeat(501)).success).toBe(false);
  });

  it("requires a discharge summary of at least 10 characters", () => {
    expect(dischargeSummarySchema.safeParse("Done").success).toBe(false);
    expect(dischargeSummarySchema.safeParse("Goals met; no follow-up needed.").success).toBe(true);
  });

  it("needs a start date for a new episode", () => {
    expect(episodeSchema.safeParse({ startDate: "" }).success).toBe(false);
    expect(episodeSchema.safeParse({ startDate: "2026-12-11", presentingConcern: "" }).data).toEqual({ startDate: "2026-12-11", presentingConcern: null });
  });
});

describe("intake validation", () => {
  it("requires presenting concerns and accepts the empty defaults otherwise", () => {
    expect(issuesToFieldErrors(intakeSchema.safeParse(EMPTY_INTAKE).error!)).toEqual({ presentingConcerns: "Describe the presenting concerns." });
    expect(intakeSchema.safeParse({ ...EMPTY_INTAKE, presentingConcerns: "Fictional" }).success).toBe(true);
  });

  it("rejects risk answers outside the fixed options", () => {
    const result = intakeSchema.safeParse({ ...EMPTY_INTAKE, presentingConcerns: "x", risk: { ...EMPTY_INTAKE.risk, clinicianJudgement: "severe" } });
    expect(result.success).toBe(false);
    expect(Object.keys(issuesToFieldErrors(result.error!))).toEqual(["risk.clinicianJudgement"]);
  });

  it("drops unknown keys so stray data never reaches a note", () => {
    const result = intakeSchema.safeParse({ ...EMPTY_INTAKE, presentingConcerns: "x", extra: "<script>" });
    expect(result.data).not.toHaveProperty("extra");
  });

  it("reads partial or malformed stored intakes safely", () => {
    expect(readIntake(null)).toEqual(EMPTY_INTAKE);
    const partial = readIntake({ presentingConcerns: "Fictional", onset: 42, risk: { selfHarm: "past" } });
    expect(partial.presentingConcerns).toBe("Fictional");
    expect(partial.onset).toBe("");
    expect(partial.risk).toEqual({ ...EMPTY_INTAKE.risk, selfHarm: "past" });
  });
});
