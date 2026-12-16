import { describe, expect, it } from "vitest";
import { fieldErrors, practiceDetailsSchema, practiceSettingsSchema, rupeesToPaise } from "@/app/lib/validation/practice";

describe("practice setup validation", () => {
  it("explains each problem on the first step in plain words", () => {
    const result = practiceDetailsSchema.safeParse({ type: "hospital", name: " a ", fullName: "", city: "" });
    expect(result.success).toBe(false);
    expect(fieldErrors(result.error!)).toEqual({
      type: "Choose the kind of practice.",
      name: "Enter at least 2 characters.",
      fullName: "Enter your name.",
    });
  });

  it("accepts a typical solo practice", () => {
    expect(practiceDetailsSchema.safeParse({ type: "solo", name: "Calm Minds", fullName: "Dr. Test", city: "" }).success).toBe(true);
    const settings = practiceSettingsSchema.parse({ languages: ["en", "ks"], sessionMinutes: "50", feeRupees: "1500", seesClients: true });
    expect(settings.sessionMinutes).toBe(50);
    expect(rupeesToPaise(settings.feeRupees)).toBe(150000);
  });

  it("rejects missing languages, odd session lengths and negative fees", () => {
    const result = practiceSettingsSchema.safeParse({ languages: [], sessionMinutes: "5", feeRupees: "-1", seesClients: true });
    expect(fieldErrors(result.error!)).toEqual({
      languages: "Choose at least one language.",
      sessionMinutes: "Sessions must be at least 15 minutes.",
      feeRupees: "The fee can't be negative.",
    });
  });

  it("converts rupees to paise without floating-point drift", () => {
    expect(rupeesToPaise(1499.99)).toBe(149999);
    expect(rupeesToPaise(0.1 + 0.2)).toBe(30);
  });
});
