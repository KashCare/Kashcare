// @vitest-environment node
/**
 * Architecture rules for the browser app, checked on every test run:
 * data only through the API, no secrets, no unsafe HTML.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const src = fileURLToPath(new URL("../src", import.meta.url));
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
const sources = files(src).map((path) => ({ path: path.slice(src.length + 1), text: readFileSync(path, "utf8") }));
const offenders = (pattern: RegExp) => sources.filter((file) => pattern.test(file.text)).map((file) => file.path);

describe("app boundaries", () => {
  it("never queries the database directly (Supabase is for sign-in only)", () => {
    expect(offenders(/\.(from|rpc|schema)\(\s*["'`]/)).toEqual([]);
    expect(offenders(/\.storage\b|\.channel\(|\.functions\.invoke/)).toEqual([]);
  });

  it("uses only the Supabase auth client, in one place", () => {
    expect(offenders(/@supabase\/(?!auth-js)/)).toEqual([]);
    expect(offenders(/@supabase\/auth-js/)).toEqual(["auth/supabase-adapter.ts"]);
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { dependencies: Record<string, string> };
    expect(Object.keys(pkg.dependencies).filter((name) => name.startsWith("@supabase/"))).toEqual(["@supabase/auth-js"]);
  });

  it("never mentions a service-role or secret key", () => {
    expect(offenders(/SERVICE_ROLE|service_role_key|SECRET_KEY/)).toEqual([]);
  });

  it("reads only the three public environment values", () => {
    const names = new Set(sources.flatMap((file) => [...file.text.matchAll(/VITE_[A-Z_]+/g)].map((m) => m[0])));
    expect([...names].sort()).toEqual(["VITE_API_URL", "VITE_SUPABASE_PUBLISHABLE_KEY", "VITE_SUPABASE_URL"]);
  });

  it("renders no raw HTML and keeps practice data out of browser storage", () => {
    expect(offenders(/dangerouslySetInnerHTML/)).toEqual([]);
    expect(offenders(/localStorage|sessionStorage|indexedDB/)).toEqual([]);
  });
});
