import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    // Tests read the shared package from source, so no build step is needed.
    alias: { "@kashcare/shared": fileURLToPath(new URL("../shared/src/index.ts", import.meta.url)) },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // Each test file builds its own in-memory Postgres.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
