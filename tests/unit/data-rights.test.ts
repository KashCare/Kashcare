import { describe, expect, it } from "vitest";
import { ALL_CONSENT_VERSIONS, consentLanguages, consentTemplate, consentWording, CURRENT_CONSENT_VERSION } from "@/app/lib/consent-templates";
import { privacyNotice, type PrivacyContact } from "@/app/lib/privacy-notice";
import { dataRequestSchema, exportReasonSchema, privacySettingsSchema } from "@/app/lib/validation/data-rights";
import { userMessage } from "@/app/lib/log";

const contact: PrivacyContact = { name: "Fictional Clinic", legalName: null, city: "Srinagar", officer: "A. Officer", email: "privacy@example.test", phone: null, retentionYears: 5 };
const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

describe("privacy settings", () => {
  it("accepts a contact and a whole number of years between 1 and 30", () => {
    const ok = privacySettingsSchema.safeParse({ officer: "A. Officer", email: "Privacy@Example.test", phone: "+91 98765-43210", retentionYears: "3" });
    expect(ok.success && ok.data).toEqual({ officer: "A. Officer", email: "privacy@example.test", phone: "+919876543210", retentionYears: 3 });
    for (const years of ["0", "31", "2.5", ""]) expect(privacySettingsSchema.safeParse({ retentionYears: years }).success).toBe(false);
    expect(privacySettingsSchema.safeParse({ email: "nope", retentionYears: "3" }).success).toBe(false);
  });
});

describe("data requests", () => {
  const base = { kind: "access", receivedVia: "phone", receivedOn: today, requesterName: "Fictional Person", summary: "Wants a copy" };
  it("needs a client unless it's a grievance", () => {
    expect(dataRequestSchema.safeParse(base).success).toBe(false);
    expect(dataRequestSchema.safeParse({ ...base, kind: "grievance" }).success).toBe(true);
    expect(dataRequestSchema.safeParse({ ...base, clientId: "00000000-0000-4000-8000-000000000001" }).success).toBe(true);
  });
  it("refuses a date in the future and an empty summary", () => {
    expect(dataRequestSchema.safeParse({ ...base, kind: "grievance", receivedOn: "2999-01-01" }).success).toBe(false);
    expect(dataRequestSchema.safeParse({ ...base, kind: "grievance", summary: " " }).success).toBe(false);
  });
  it("exports need a reason", () => {
    expect(exportReasonSchema.safeParse("  ").success).toBe(false);
    expect(exportReasonSchema.safeParse("DR-0004").success).toBe(true);
  });
});

describe("consent wording", () => {
  it("records new data consents against the DPDP notice wording, available in Hindi", () => {
    expect(CURRENT_CONSENT_VERSION.data_processing).toBe("data_processing-v2");
    expect(consentLanguages("data_processing-v2")).toEqual(["en", "hi"]);
    expect(consentLanguages("therapy-v1")).toEqual(["en"]);
    expect(consentWording("therapy-v1", "hi")).toBeNull();
  });
  it("every translation has the same number of points as the English", () => {
    for (const version of ALL_CONSENT_VERSIONS) {
      const template = consentTemplate(version)!;
      for (const translation of Object.values(template.translations ?? {})) {
        expect(translation.points).toHaveLength(template.points.length);
        expect(translation.title.length).toBeGreaterThan(5);
      }
    }
  });
  it("the DPDP wording covers purpose, rights, withdrawal and the Data Protection Board", () => {
    const text = consentWording("data_processing-v2", "en")!.points.join(" ");
    for (const phrase of ["What is collected", "Why", "How long", "withdraw", "corrected or erased", "Data Protection Board of India", "not used to train AI"]) expect(text).toContain(phrase);
  });
});

describe("privacy notice", () => {
  it("fills in the practice, retention period and grievance contact in both languages", () => {
    const en = privacyNotice(contact, "en");
    const hi = privacyNotice(contact, "hi");
    expect(en.title).toContain("Fictional Clinic");
    expect(JSON.stringify(en)).toContain("5 years after your last session");
    expect(JSON.stringify(hi)).toContain("5 वर्ष");
    expect(hi.sections).toHaveLength(en.sections.length);
    expect(JSON.stringify([en, hi])).not.toMatch(/undefined|null/);
  });
  it("says one year, not one years", () => {
    expect(JSON.stringify(privacyNotice({ ...contact, retentionYears: 1 }, "en"))).toContain("1 year after");
  });
});

describe("error messages", () => {
  it("explains the new database refusals without echoing their text", () => {
    expect(userMessage({ message: "client_erasure_requested" })).toMatch(/restricted/);
    expect(userMessage({ message: "retention_period_not_over" })).toMatch(/retention period/);
    expect(userMessage({ message: "cancel_upcoming_sessions_first" })).toMatch(/upcoming sessions/);
  });
});
