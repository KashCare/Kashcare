import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx|js|mjs)$/.test(name) ? [path] : [];
  });
}

const appFiles = [...sourceFiles(join(root, "app")), ...sourceFiles(join(root, "src")), join(root, "proxy.ts")];

describe("secrets stay server-side", () => {
  it("the app never reads the service-role key (only the seed script and tests may)", () => {
    const offenders = appFiles.filter((file) => /SERVICE_ROLE/.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("no public (NEXT_PUBLIC_) variable carries a secret", () => {
    const offenders = appFiles.filter((file) => /NEXT_PUBLIC_[A-Z_]*(SECRET|SERVICE|PRIVATE)/.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("server-side modules that talk to the database are marked server-only", () => {
    for (const file of ["app/lib/server/tenancy.ts", "app/lib/server/email.ts"]) {
      expect(readFileSync(join(root, file), "utf8")).toMatch(/^import "server-only";/);
    }
  });
});
