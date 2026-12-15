import { describe, expect, it } from "vitest";
import { consentSchema, issuesToFieldErrors } from "@/app/lib/validation/clients";
import { auditQuery, readAuditFilters } from "@/app/lib/audit-filters";
import { csvCell, csvRow } from "@/app/lib/csv";
import { CURRENT_CONSENT_VERSION, consentTemplate } from "@/app/lib/consent-templates";

const GUARDIAN = "00000000-0000-4000-8000-000000000601";
const base = { type: "therapy", status: "granted", method: "in_person_signature", givenBy: "client", guardianId: "", acknowledged: true };

describe("consent form validation", () => {
  it("accepts a client's own agreement and turns a blank guardian into null", () => {
    const result = consentSchema.safeParse(base);
    expect(result.success).toBe(true);
    expect(result.data?.guardianId).toBeNull();
  });

  it("needs a method and an acknowledgement when consent is agreed now", () => {
    const result = consentSchema.safeParse({ ...base, method: undefined, acknowledged: false });
    expect(result.success).toBe(false);
    const errors = issuesToFieldErrors(result.error!);
    expect(errors.method).toMatch(/how consent was given/i);
    expect(errors.acknowledged).toMatch(/explained/i);
  });

  it("lets a request be recorded without a method or acknowledgement", () => {
    expect(consentSchema.safeParse({ ...base, status: "pending", method: undefined, acknowledged: false }).success).toBe(true);
  });

  it("needs a real guardian when a guardian gives consent", () => {
    expect(consentSchema.safeParse({ ...base, givenBy: "guardian" }).success).toBe(false);
    expect(consentSchema.safeParse({ ...base, givenBy: "guardian", guardianId: "not-a-uuid" }).success).toBe(false);
    expect(consentSchema.safeParse({ ...base, givenBy: "guardian", guardianId: GUARDIAN }).success).toBe(true);
  });

  it("refuses an unknown consent type or a 'revoked' status (revoking has its own action)", () => {
    expect(consentSchema.safeParse({ ...base, type: "marketing" }).success).toBe(false);
    expect(consentSchema.safeParse({ ...base, status: "revoked" }).success).toBe(false);
  });

  it("has current wording for every consent type", () => {
    for (const version of Object.values(CURRENT_CONSENT_VERSION)) expect(consentTemplate(version)?.points.length).toBeGreaterThan(0);
  });
});

describe("audit filters", () => {
  it("keeps valid values and drops anything malformed", () => {
    const filters = readAuditFilters(
      new URLSearchParams({ from: "2026-12-01", to: "12/14/2026", actor: GUARDIAN, action: "drop", entity: "notes'; --", client: GUARDIAN, before: "-5" })
    );
    expect(filters).toEqual({ from: "2026-12-01", to: "", actor: GUARDIAN, action: "", entity: "", client: GUARDIAN, before: null });
  });

  it("reads a page cursor and round-trips through the query string", () => {
    const filters = readAuditFilters({ action: "export", entity: "audit_events", before: "120" });
    expect(filters).toMatchObject({ action: "export", entity: "audit_events", before: 120 });
    expect(readAuditFilters(new URLSearchParams(auditQuery(filters)))).toEqual(filters);
    expect(auditQuery(filters, { before: null })).toBe("action=export&entity=audit_events");
  });
});

describe("CSV export cells", () => {
  it("quotes values and doubles embedded quotes", () => {
    expect(csvRow(["a,b", 'say "hi"', null, 7])).toBe('"a,b","say ""hi""","","7"');
  });

  it("neutralises cells a spreadsheet would run as a formula", () => {
    for (const bad of ["=HYPERLINK(\"x\")", "+1", "-1+2", "@SUM(A1)"]) expect(csvCell(bad).startsWith(`"'`)).toBe(true);
    expect(csvCell("Reason: fine")).toBe('"Reason: fine"');
  });
});
