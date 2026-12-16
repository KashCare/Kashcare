import { describe, expect, it } from "vitest";

import { looksSecret, readEnv } from "@/lib/env";

const good = {
  VITE_SUPABASE_URL: "https://fictional-dev.supabase.co/",
  VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fictional0000000000",
  VITE_API_URL: "http://localhost:4000/",
};

const jwt = (payload: object) => `e30.${btoa(JSON.stringify(payload)).replace(/=+$/, "")}.sig`;

describe("browser configuration", () => {
  it("reads the three public values", () => {
    expect(readEnv(good)).toEqual({
      ok: true,
      env: { supabaseUrl: "https://fictional-dev.supabase.co", supabaseKey: "sb_publishable_fictional0000000000", apiUrl: "http://localhost:4000" },
    });
  });

  it("lists what's missing", () => {
    expect(readEnv({})).toEqual({ ok: false, problems: ["VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY", "VITE_API_URL"] });
  });

  it("refuses a secret or service-role key", () => {
    expect(looksSecret("sb_secret_abc")).toBe(true);
    expect(looksSecret(jwt({ role: "service_role" }))).toBe(true);
    expect(looksSecret(jwt({ role: "anon" }))).toBe(false);
    const result = readEnv({ ...good, VITE_SUPABASE_PUBLISHABLE_KEY: "sb_secret_abc" });
    expect(result.ok).toBe(false);
  });
});
