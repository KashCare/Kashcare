import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const src = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": src("./src"),
      // Read the shared package from source: no build step, instant reloads.
      "@kashcare/shared": src("../../packages/shared/src/index.ts"),
    },
  },
  // 5173 is a common default that other local projects use; KashCare's app runs on 5180.
  server: { port: 5180, strictPort: true },
  preview: { port: 5180, strictPort: true },
  build: { sourcemap: true },
  test: {
    environment: "jsdom",
    include: ["test/**/*.test.{ts,tsx}"],
    setupFiles: ["./test/setup.ts"],
  },
});
