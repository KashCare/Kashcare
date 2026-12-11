import { afterEach, describe, expect, it, vi } from "vitest";
import { logError, logEvent, userMessage } from "@/app/lib/log";

afterEach(() => vi.restoreAllMocks());

function captured(spy: { mock: { calls: unknown[][] } }) {
  return spy.mock.calls.map((call) => String(call[0])).join("\n");
}

describe("PHI-safe logger", () => {
  it("drops fields that are not ids, codes or counts", () => {
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    logEvent("note.saved", {
      note_id: "3f1c2a7e-1111-4222-8333-444455556666",
      count: 2,
      content: "Client reported FICTIONAL-SYMPTOM",
      diagnosis: "FICTIONAL-DX",
      email: "person@example.test",
      clientName: "FICTIONAL-NAME",
    });
    const out = captured(spy);
    expect(out).toContain("note.saved");
    expect(out).toContain("3f1c2a7e-1111-4222-8333-444455556666");
    for (const secret of ["FICTIONAL-SYMPTOM", "FICTIONAL-DX", "person@example.test", "FICTIONAL-NAME"]) {
      expect(out).not.toContain(secret);
    }
  });

  it("redacts free text even under an allowed key", () => {
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    logEvent("x", { status: "feels low since mother died", client_id: "+91 98765 43210" });
    const out = captured(spy);
    expect(out).not.toContain("mother");
    expect(out).not.toContain("98765");
  });

  it("logs database errors by code only, never their message", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    logError("client.update_failed", {
      code: "23505",
      message: 'duplicate key value violates unique constraint "x" DETAIL: Key (phone)=(+919999900000) already exists.',
    });
    const out = captured(spy);
    expect(out).toContain("23505");
    expect(out).not.toContain("9999900000");
  });
});

describe("userMessage", () => {
  it("maps KashCare errors to friendly text and hides raw database text", () => {
    expect(userMessage({ message: "invitation_invalid" })).toMatch(/invitation link is invalid/);
    expect(userMessage({ message: "new row violates row-level security policy" })).toMatch(/permission/);
    expect(userMessage({ message: "Key (phone)=(+919999900000) already exists" })).toBe("Something went wrong. Please try again.");
  });
});
