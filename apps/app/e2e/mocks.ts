import type { Page } from "@playwright/test";

export const SUPABASE = "https://e2e-fictional.supabase.co";
export const API = "https://api.e2e-fictional.test";

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const USER_ID = "8d6f3c1e-2b7a-4c39-9a51-0f4e2d7b6a10";
const now = () => Math.floor(Date.now() / 1000);
/** Shaped like a Supabase access token; only the mocked API reads it. */
const accessToken = () =>
  `${b64({ alg: "ES256", typ: "JWT" })}.${b64({ sub: USER_ID, role: "authenticated", aud: "authenticated", exp: now() + 3600 })}.e2e`;

export const PRACTICES = [
  { practiceId: "1c2b3a4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", practiceName: "Fictional Valley Clinic", practiceType: "clinic", isDemo: false, roles: ["clinician"] },
  { practiceId: "2d3c4b5a-6f7e-4b8c-9d0e-1f2a3b4c5d6e", practiceName: "Fictional Campus Wellbeing", practiceType: "campus", isDemo: true, roles: ["campus_coordinator"] },
];

type Options = { password?: string; memberships?: typeof PRACTICES };

/** Mocks Supabase Auth and the KashCare API, and blocks everything else external. */
export async function mockServices(page: Page, options: Options = {}) {
  const password = options.password ?? "a-fictional-password";
  const seen = { apiAuthHeaders: [] as string[], external: [] as string[] };

  await page.route(
    (url) => url.hostname !== "localhost",
    async (route) => {
      const url = new URL(route.request().url());
      seen.external.push(url.origin);
      await route.abort("blockedbyclient");
    }
  );

  await page.route(`${SUPABASE}/auth/v1/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "password") {
      const body = request.postDataJSON() as { email: string; password: string };
      if (body.password !== password) {
        return route.fulfill({ status: 400, headers: cors, json: { error_code: "invalid_credentials", msg: "Invalid login credentials" } });
      }
      return route.fulfill({
        status: 200,
        headers: cors,
        json: {
          access_token: accessToken(),
          token_type: "bearer",
          expires_in: 3600,
          expires_at: now() + 3600,
          refresh_token: "e2e-refresh-token",
          user: { id: USER_ID, aud: "authenticated", role: "authenticated", email: body.email, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
        },
      });
    }
    if (url.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers: cors });
    return route.fulfill({ status: 404, headers: cors, json: { error_code: "not_found", msg: "Not mocked" } });
  });

  await page.route(`${API}/**`, async (route) => {
    const request = route.request();
    const cors = {
      "Access-Control-Allow-Origin": "http://localhost:5181",
      "Access-Control-Allow-Headers": "authorization, content-type",
      "Access-Control-Expose-Headers": "X-Request-Id",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    seen.apiAuthHeaders.push(request.headers()["authorization"] ?? "");
    if (new URL(request.url()).pathname === "/v1/me") {
      return route.fulfill({
        status: 200,
        headers: cors,
        json: { user: { id: USER_ID, email: "asha.fictional@example.test", aal: "aal1" }, memberships: options.memberships ?? PRACTICES },
      });
    }
    return route.fulfill({ status: 404, headers: cors, json: { error: { code: "not_found", message: "Not found." } } });
  });

  return seen;
}
