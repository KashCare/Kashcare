// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const tokens = (css: string) => {
  const root = css.slice(css.indexOf(":root {"), css.indexOf("\n}", css.indexOf(":root {")));
  return Object.fromEntries([...root.matchAll(/(--kc-[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
};

describe("design tokens", () => {
  it("match the web app's tokens exactly", () => {
    const web = tokens(read("../../web/app/design-system.css"));
    const app = tokens(read("../src/styles/tokens.css"));
    expect(Object.keys(web).length).toBeGreaterThan(60);
    expect(app).toEqual(web);
  });
});
