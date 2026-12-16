import { defineConfig, devices } from "@playwright/test";

/**
 * Browser tests for the therapist app. Supabase Auth and the API are mocked
 * at the network layer (see e2e/mocks.ts), and every other request leaving
 * the page is blocked, so no real service is ever contacted.
 */
const port = 5181;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], channel: process.env.PLAYWRIGHT_BUNDLED ? undefined : "chrome" } },
    { name: "mobile", use: { ...devices["Pixel 7"], channel: process.env.PLAYWRIGHT_BUNDLED ? undefined : "chrome" } },
  ],
  webServer: {
    command: `npx vite --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      VITE_SUPABASE_URL: "https://e2e-fictional.supabase.co",
      VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_e2e_fictional_key_000000",
      VITE_API_URL: "https://api.e2e-fictional.test",
    },
  },
});
