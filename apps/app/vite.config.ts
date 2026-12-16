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
  build: {
    sourcemap: true,
    // Libraries in their own long-lived chunks, so an app release doesn't
    // make returning users download React again.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: "router-query", test: /node_modules[\\/](react-router|@tanstack)[\\/]/ },
            { name: "auth", test: /node_modules[\\/]@supabase[\\/]/ },
            { name: "zod", test: /node_modules[\\/]zod[\\/]/ },
            { name: "ui", test: /node_modules[\\/](@radix-ui|@floating-ui|react-remove-scroll|react-style-singleton|use-callback-ref|use-sidecar|get-nonce|tslib|aria-hidden)[\\/]/ },
          ],
        },
      },
    },
  },
  test: {
    environment: "jsdom",
    include: ["test/**/*.test.{ts,tsx}"],
    setupFiles: ["./test/setup.ts"],
  },
});
