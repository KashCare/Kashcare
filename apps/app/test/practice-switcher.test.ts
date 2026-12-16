import { describe, expect, it } from "vitest";

import { navItems } from "@/components/shell/nav";
import { pathInPractice } from "@/components/shell/practice-switcher";
import { CAMPUS, CLINIC } from "./fakes";

describe("practice navigation", () => {
  it("keeps the same section when switching practice", () => {
    expect(pathInPractice(`/p/${CLINIC.practiceId}/clients`, CAMPUS.practiceId)).toBe(`/p/${CAMPUS.practiceId}/clients`);
    expect(pathInPractice("/account", CAMPUS.practiceId)).toBe(`/p/${CAMPUS.practiceId}/clients`);
  });

  it("builds the menu from the user's role and practices", () => {
    expect(navItems(CLINIC, 1).map((item) => item.label)).toEqual(["Clients", "Account"]);
    expect(navItems(CAMPUS, 2).map((item) => item.label)).toEqual(["Students", "Practices", "Account"]);
    expect(navItems(null, 2).map((item) => item.label)).toEqual(["Practices", "Account"]);
  });
});
