import type { Page } from "@playwright/test";

export const SUPABASE = "https://e2e-fictional.supabase.co";
export const API = "https://api.e2e-fictional.test";
export const VALID_CODE = "123456";

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const USER_ID = "8d6f3c1e-2b7a-4c39-9a51-0f4e2d7b6a10";
const now = () => Math.floor(Date.now() / 1000);

export const CLINIC = {
  practiceId: "1c2b3a4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  practiceName: "Fictional Valley Clinic",
  practiceType: "clinic",
  isDemo: false,
  roles: ["clinician"],
};
export const CAMPUS = {
  practiceId: "2d3c4b5a-6f7e-4b8c-9d0e-1f2a3b4c5d6e",
  practiceName: "Fictional Campus Wellbeing",
  practiceType: "campus",
  isDemo: true,
  roles: ["campus_coordinator"],
};

const CLIENTS = [
  { id: "3e4d5c6b-7a8f-4c9d-8e1f-2a3b4c5d6e7f", code: "KC-0001", name: "Fictional Meera", status: "active", clinicianId: null, clinicianName: "Dr Fictional Rao", nextSessionAt: "2026-12-18T05:30:00Z", lastSessionAt: "2026-12-11T05:30:00Z", therapyConsent: "granted" },
  { id: "4f5e6d7c-8b9a-4d0e-9f2a-3b4c5d6e7f80", code: "KC-0002", name: "Fictional Kabir", status: "active", clinicianId: null, clinicianName: null, nextSessionAt: null, lastSessionAt: null, therapyConsent: "pending" },
];

type Factor = { id: string; factor_type: "totp"; status: "verified" | "unverified"; friendly_name: string; created_at: string; updated_at: string };
type Options = { password?: string; memberships?: object[]; verifiedFactor?: boolean };

/**
 * A small stand-in for Supabase Auth and the KashCare API, at the network
 * layer. Everything else leaving the page is blocked.
 */
export async function mockServices(page: Page, options: Options = {}) {
  const password = options.password ?? "a-fictional-password";
  const memberships = options.memberships ?? [CLINIC, CAMPUS];
  const factors: Factor[] = options.verifiedFactor
    ? [{ id: "factor-1", factor_type: "totp", status: "verified", friendly_name: "Authenticator app", created_at: "2026-12-01T05:00:00Z", updated_at: "2026-12-01T05:00:00Z" }]
    : [];
  let aal: "aal1" | "aal2" = "aal1";
  const seen = { apiAuthHeaders: [] as string[], external: [] as string[], clientQueries: [] as string[] };

  const user = (email = "asha.fictional@example.test") => ({
    id: USER_ID,
    aud: "authenticated",
    role: "authenticated",
    email,
    app_metadata: {},
    user_metadata: {},
    factors: factors.length ? factors : undefined,
    created_at: "2026-12-01T05:00:00Z",
  });
  const session = () => ({
    access_token: `${b64({ alg: "ES256", typ: "JWT" })}.${b64({ sub: USER_ID, role: "authenticated", aud: "authenticated", aal, exp: now() + 3600 })}.e2e`,
    token_type: "bearer",
    expires_in: 3600,
    expires_at: now() + 3600,
    refresh_token: `e2e-refresh-${aal}`,
    user: user(),
  });
  const tokenAal = (header: string | undefined) => {
    try {
      return JSON.parse(Buffer.from((header ?? "").split(" ")[1].split(".")[1], "base64url").toString()).aal as string;
    } catch {
      return "aal1";
    }
  };

  await page.route(
    (url) => url.hostname !== "localhost",
    async (route) => {
      seen.external.push(new URL(route.request().url()).origin);
      await route.abort("blockedbyclient");
    }
  );

  await page.route(`${SUPABASE}/auth/v1/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/auth/v1", "");
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" };
    const json = (status: number, body: unknown) => route.fulfill({ status, headers: cors, json: body });
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });

    if (path === "/token" && url.searchParams.get("grant_type") === "password") {
      const body = request.postDataJSON() as { email: string; password: string };
      if (body.password !== password) return json(400, { error_code: "invalid_credentials", msg: "Invalid login credentials" });
      aal = "aal1";
      return json(200, session());
    }
    if (path === "/token" && url.searchParams.get("grant_type") === "refresh_token") return json(200, session());
    if (path === "/user") return json(200, user());
    if (path === "/logout") return route.fulfill({ status: 204, headers: cors });
    if (path === "/factors" && request.method() === "POST") {
      factors.push({ id: "factor-new", factor_type: "totp", status: "unverified", friendly_name: "Authenticator app", created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
      return json(200, {
        id: "factor-new",
        type: "totp",
        friendly_name: "Authenticator app",
        // Raw SVG, as the Auth server sends it; auth-js adds an unencoded data: prefix.
        totp: { qr_code: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"160\" height=\"160\" viewBox=\"0 0 4 4\"><rect width=\"4\" height=\"4\" fill=\"#fff\"/><rect x=\"1\" y=\"1\" width=\"2\" height=\"2\" fill=\"#000\"/></svg>", secret: "FICTIONALSECRET234", uri: "otpauth://totp/KashCare" },
      });
    }
    const factor = /^\/factors\/([^/]+)(\/challenge|\/verify)?$/.exec(path);
    if (factor) {
      const [, id, action] = factor;
      if (!action && request.method() === "DELETE") {
        factors.splice(factors.findIndex((f) => f.id === id), 1);
        return json(200, { id });
      }
      if (action === "/challenge") return json(200, { id: "challenge-1", type: "totp", expires_at: now() + 300 });
      if (action === "/verify") {
        const body = request.postDataJSON() as { code: string };
        if (body.code !== VALID_CODE) return json(422, { error_code: "mfa_verification_failed", msg: "Invalid TOTP code entered" });
        const target = factors.find((f) => f.id === id);
        if (target) target.status = "verified";
        aal = "aal2";
        return json(200, session());
      }
    }
    return json(404, { error_code: "not_found", msg: "Not mocked" });
  });

  await page.route(`${API}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const cors = {
      "Access-Control-Allow-Origin": "http://localhost:5181",
      "Access-Control-Allow-Headers": "authorization, content-type",
      "Access-Control-Expose-Headers": "X-Request-Id",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const auth = request.headers()["authorization"];
    seen.apiAuthHeaders.push(auth ?? "");
    const mfaRequired = tokenAal(auth) !== "aal2" && factors.some((f) => f.status === "verified");
    if (url.pathname === "/v1/me") {
      return route.fulfill({
        status: 200,
        headers: cors,
        json: { user: { id: USER_ID, email: "asha.fictional@example.test", aal: tokenAal(auth) }, mfaRequired, memberships: mfaRequired ? [] : memberships },
      });
    }
    if (/^\/v1\/practices\/[^/]+\/clients$/.test(url.pathname)) {
      seen.clientQueries.push(url.search);
      const q = (url.searchParams.get("search") ?? "").toLowerCase();
      return route.fulfill({ status: 200, headers: cors, json: { clients: CLIENTS.filter((c) => c.name.toLowerCase().includes(q)) } });
    }
    return route.fulfill({ status: 404, headers: cors, json: { error: { code: "not_found", message: "Not found." } } });
  });

  return seen;
}
