import { buildWorld, type World } from "@kashcare/db/fixtures";
import type { ArgumentsHost } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { ApiExceptionFilter } from "../src/common/exception-filter.js";
import { silenceLogs } from "../src/common/log.js";
import { ConfigError, loadConfig } from "../src/config.js";
import type { SqlClient } from "../src/db/database.js";
import { requirePermission } from "../src/practices/practice-access.js";
import { signingKeys, startApi, userClaims } from "./support.js";

const baseEnv = {
  DATABASE_URL: "postgres://kashcare_api@localhost:5432/postgres",
  SUPABASE_URL: "https://fictional-dev-project.supabase.co/",
};

describe("configuration", () => {
  it("fills safe defaults", () => {
    const config = loadConfig(baseEnv);
    expect(config).toMatchObject({
      nodeEnv: "development",
      port: 4000,
      supabaseUrl: "https://fictional-dev-project.supabase.co",
      appOrigins: ["http://localhost:5180"],
      docs: true,
      trustProxy: false,
    });
  });

  it("refuses to start with the service-role or secret key in its environment", () => {
    expect(() => loadConfig({ ...baseEnv, SUPABASE_SERVICE_ROLE_KEY: "x" })).toThrow(ConfigError);
    expect(() => loadConfig({ ...baseEnv, SUPABASE_SECRET_KEY: "x" })).toThrow(/never uses the service-role/);
  });

  it("requires the database and Supabase settings", () => {
    expect(() => loadConfig({ SUPABASE_URL: baseEnv.SUPABASE_URL })).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ DATABASE_URL: "mysql://nope", SUPABASE_URL: baseEnv.SUPABASE_URL })).toThrow(/DATABASE_URL/);
  });

  it("in production: https origins only, and docs off unless asked for", () => {
    expect(() => loadConfig({ ...baseEnv, NODE_ENV: "production", APP_ORIGINS: "http://app.example" })).toThrow(/https/);
    expect(loadConfig({ ...baseEnv, NODE_ENV: "production", APP_ORIGINS: "https://app.example" }).docs).toBe(false);
    expect(() => loadConfig({ ...baseEnv, APP_ORIGINS: "https://app.example/path" })).toThrow(/not an origin/);
  });

  it("uses the mock payment gateway in development only; production refuses it", () => {
    expect(loadConfig(baseEnv)).toMatchObject({ paymentGateway: "mock", gatewaySecret: null });
    expect(loadConfig({ ...baseEnv, PAYMENT_GATEWAY: "off" }).paymentGateway).toBe("off");
    const production = { ...baseEnv, NODE_ENV: "production", APP_ORIGINS: "https://app.example" };
    expect(loadConfig(production).paymentGateway).toBe("off");
    expect(() => loadConfig({ ...production, PAYMENT_GATEWAY: "mock" })).toThrow(/can't run in production/);
    expect(() => loadConfig({ ...baseEnv, MOCK_GATEWAY_SECRET: "short" })).toThrow(/MOCK_GATEWAY_SECRET/);
  });

  it("uses the mock message sender in development only; production refuses it", () => {
    expect(loadConfig(baseEnv)).toMatchObject({ messaging: "mock", reminderIntervalSeconds: 60 });
    expect(loadConfig({ ...baseEnv, REMINDER_INTERVAL_SECONDS: "0" }).reminderIntervalSeconds).toBe(0);
    expect(() => loadConfig({ ...baseEnv, REMINDER_INTERVAL_SECONDS: "-1" })).toThrow(/REMINDER_INTERVAL_SECONDS/);
    const production = { ...baseEnv, NODE_ENV: "production", APP_ORIGINS: "https://app.example" };
    expect(loadConfig(production).messaging).toBe("off");
    expect(() => loadConfig({ ...production, MESSAGING: "mock" })).toThrow(/MESSAGING/);
  });
});

function runFilter(exception: unknown) {
  const json = vi.fn();
  const res = { status: vi.fn(() => ({ json })) };
  const req = { requestId: "req-12345678", baseUrl: "", route: { path: "/v1/things" } };
  const host = { switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }) } as unknown as ArgumentsHost;
  silenceLogs(true);
  new ApiExceptionFilter().catch(exception, host);
  return { status: (res.status.mock.calls[0] as unknown[])[0], body: json.mock.calls[0][0] };
}

const dbError = (code: string, message: string) => Object.assign(new Error(message), { code, detail: "Key (phone)=(+91 98765 43210) already exists." });

describe("database errors", () => {
  it("passes the KashCare function codes through with an HTTP status", () => {
    expect(runFilter(dbError("P0002", "not_found"))).toMatchObject({ status: 404, body: { error: { code: "not_found" } } });
    expect(runFilter(dbError("42501", "forbidden"))).toMatchObject({ status: 403, body: { error: { code: "forbidden" } } });
    expect(runFilter(dbError("42501", "not_found_or_forbidden")).status).toBe(404);
    expect(runFilter(dbError("23514", "close_episodes_first"))).toMatchObject({
      status: 422,
      body: { error: { code: "close_episodes_first" } },
    });
  });

  it("never returns Postgres messages or details, which can quote personal data", () => {
    const { status, body } = runFilter(
      dbError("23505", 'duplicate key value violates unique constraint "clients_phone_key"')
    );
    expect(status).toBe(409);
    expect(body.error.code).toBe("conflict");
    expect(JSON.stringify(body)).not.toMatch(/98765|phone|duplicate/);
  });

  it("hides unexpected errors behind a generic 500", () => {
    const { status, body } = runFilter(new Error("connect ECONNREFUSED 10.0.0.5:5432 user=kashcare_api"));
    expect(status).toBe(500);
    expect(body).toEqual({ error: { code: "internal_error", message: "Something went wrong on our side.", requestId: "req-12345678" } });
  });
});

describe("server-side role check", () => {
  const sqlReturning = (roles: string[]): SqlClient => ({
    query: async () => ({
      rows: [{ tenant_id: "1c2b3a4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", roles, name: "Fictional Clinic", type: "clinic", is_demo: false }] as never[],
    }),
  });
  const identity = { userId: "8d6f3c1e-2b7a-4c39-9a51-0f4e2d7b6a10", email: null, aal: "aal1" as const, sessionId: null };

  it("refuses a member whose role doesn't allow the action", async () => {
    await expect(requirePermission(sqlReturning(["front_desk"]), identity, "1c2b3a4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", "audit", "read")).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(requirePermission(sqlReturning(["front_desk"]), identity, "1c2b3a4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", "note", "read")).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("allows what the permission table allows", async () => {
    const membership = await requirePermission(sqlReturning(["owner"]), identity, "1c2b3a4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", "audit", "read");
    expect(membership.roles).toEqual(["owner"]);
  });

  it("drops roles it doesn't know", async () => {
    const membership = await requirePermission(sqlReturning(["clinician", "superuser"]), identity, "1c2b3a4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", "client", "read");
    expect(membership.roles).toEqual(["clinician"]);
  });
});

describe("running API", () => {
  let world: World;
  let keys: Awaited<ReturnType<typeof signingKeys>>;

  beforeAll(async () => {
    world = await buildWorld();
    keys = await signingKeys();
  });
  afterAll(async () => world.db.close());

  it("rate-limits per client address, in the usual error shape", async () => {
    const { app, server } = await startApi(world.db, keys.verifier, { rateLimit: 3 });
    for (let i = 0; i < 3; i += 1) expect((await request(server).get("/health")).status).toBe(200);
    const limited = await request(server).get("/health");
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe("too_many_requests");
    await app.close();
  });

  it("reports the database as unavailable without failing liveness", async () => {
    const down = { connect: () => Promise.reject(Object.assign(new Error("down"), { code: "ECONNREFUSED" })), end: async () => undefined };
    const { app, server } = await startApi(world.db, keys.verifier, { connector: down });
    expect((await request(server).get("/health")).status).toBe(200);
    const ready = await request(server).get("/health/ready");
    expect(ready.status).toBe(503);
    expect(ready.body).toEqual({ status: "unavailable", database: "unavailable" });
    await app.close();
  });

  it("logs the route pattern and status, never the query string or token", async () => {
    const { app, server } = await startApi(world.db, keys.verifier);
    const lines: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((line: string) => void lines.push(line));
    silenceLogs(false);
    const token = await keys.sign(userClaims(world.users.desk));
    await request(server)
      .get(`/v1/practices/${world.tenants.A}/clients?search=Fictional%20Asha`)
      .set("Authorization", `Bearer ${token}`);
    silenceLogs(true);
    spy.mockRestore();
    await app.close();

    const entry = lines.map((line) => JSON.parse(line)).find((e) => e.msg === "request");
    expect(entry).toMatchObject({ method: "GET", route: "/v1/practices/:practiceId/clients", status: 200 });
    const all = lines.join("\n");
    expect(all).not.toContain("Asha");
    expect(all).not.toContain(world.tenants.A);
    expect(all).not.toContain(token.slice(0, 20));
  });
});
