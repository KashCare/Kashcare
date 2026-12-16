/**
 * The API end to end: HTTP in, real migrations and RLS underneath.
 *
 * The central claim: one practice can't read another practice's data through
 * the API, and the API never reads data as anyone but the verified caller.
 */
import { buildWorld, type World } from "@kashcare/db/fixtures";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { meResponseSchema, clientListResponseSchema, apiErrorSchema } from "@kashcare/shared";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { APP_ORIGIN, signingKeys, startApi, userClaims, type TestUser } from "./support.js";

let world: World;
let app: NestExpressApplication;
let server: ReturnType<NestExpressApplication["getHttpServer"]>;
let keys: Awaited<ReturnType<typeof signingKeys>>;

const tokenFor = (user: TestUser, extra = {}) => keys.sign(userClaims(user, extra));
const get = async (path: string, user?: TestUser) => {
  const req = request(server).get(path);
  return user ? req.set("Authorization", `Bearer ${await tokenFor(user)}`) : req;
};

beforeAll(async () => {
  world = await buildWorld();
  keys = await signingKeys();
  ({ app, server } = await startApi(world.db, keys.verifier));
});
afterAll(async () => {
  await app.close();
  await world.db.close();
});

describe("health", () => {
  it("reports liveness without a token", async () => {
    const res = await get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("reports database readiness without reading data", async () => {
    const res = await get("/health/ready");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", database: "ok" });
  });
});

describe("authentication", () => {
  it("refuses a request without a token", async () => {
    const res = await get("/v1/me");
    expect(res.status).toBe(401);
    expect(apiErrorSchema.parse(res.body).error.code).toBe("not_authenticated");
  });

  it("refuses malformed, foreign and expired tokens", async () => {
    const other = await signingKeys();
    const cases: [string, string][] = [
      ["Bearer not-a-token", "not_authenticated"],
      [`Bearer ${await other.sign(userClaims(world.users.ownerA))}`, "token_invalid"],
      [`Bearer ${await keys.sign(userClaims(world.users.ownerA), { issuer: "https://elsewhere.example/auth/v1" })}`, "token_invalid"],
      [`Bearer ${await keys.sign(userClaims(world.users.ownerA), { audience: "something-else" })}`, "token_invalid"],
      [`Bearer ${await keys.sign(userClaims(world.users.ownerA), { expiresIn: "-1m" })}`, "token_expired"],
      [`Bearer ${await keys.sign(userClaims(world.users.ownerA, { role: "service_role" }))}`, "token_not_a_user"],
      [`Bearer ${await keys.sign(userClaims(world.users.ownerA, { role: "anon" }))}`, "token_not_a_user"],
      [`Bearer ${await keys.sign(userClaims(world.users.ownerA, { is_anonymous: true }))}`, "token_not_a_user"],
      [`Bearer ${await keys.sign(userClaims(world.users.ownerA, { sub: "not-a-uuid" }))}`, "token_invalid"],
    ];
    for (const [header, code] of cases) {
      const res = await request(server).get("/v1/me").set("Authorization", header);
      expect(res.status, code).toBe(401);
      expect(res.body.error.code).toBe(code);
    }
  });

  it("refuses an unsigned (alg none) token", async () => {
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const now = Math.floor(Date.now() / 1000);
    const unsigned = `${encode({ alg: "none", typ: "JWT" })}.${encode({
      ...userClaims(world.users.ownerA),
      iss: "https://fictional-test-project.supabase.co/auth/v1",
      aud: "authenticated",
      iat: now,
      exp: now + 300,
    })}.`;
    const res = await request(server).get("/v1/me").set("Authorization", `Bearer ${unsigned}x`);
    expect(res.status).toBe(401);
  });
});

describe("GET /v1/me", () => {
  it("returns the caller and only their own practices", async () => {
    const a = meResponseSchema.parse((await get("/v1/me", world.users.ownerA)).body);
    expect(a.user.id).toBe(world.users.ownerA.id);
    expect(a.memberships.map((m) => m.practiceId)).toEqual([world.tenants.A]);
    expect(a.memberships[0].roles).toContain("owner");

    const b = meResponseSchema.parse((await get("/v1/me", world.users.ownerB)).body);
    expect(b.memberships.map((m) => m.practiceId)).toEqual([world.tenants.B]);

    const desk = meResponseSchema.parse((await get("/v1/me", world.users.desk)).body);
    expect(desk.memberships).toEqual([expect.objectContaining({ practiceId: world.tenants.A, roles: ["front_desk"] })]);
  });

  it("returns no practices for someone with no membership", async () => {
    const stranger = { id: randomUUID(), email: "stranger@example.test" };
    const res = await get("/v1/me", stranger);
    expect(res.status).toBe(200);
    expect(res.body.memberships).toEqual([]);
  });
});

describe("MFA step-up", () => {
  it("hides practices until a user with a verified factor completes the second step", async () => {
    const user = world.users.ownerC;
    await world.db.query("insert into auth.mfa_factors (user_id, status) values ($1, 'verified')", [user.id]);
    try {
      const aal1 = meResponseSchema.parse((await get("/v1/me", user)).body);
      expect(aal1).toMatchObject({ mfaRequired: true, memberships: [] });
      const list = await get(`/v1/practices/${world.tenants.C}/clients`, user);
      expect(list.status).toBe(401);
      expect(list.body.error).toMatchObject({ code: "mfa_required", message: "Enter the code from your authenticator app to continue." });

      const token = await keys.sign(userClaims(user, { aal: "aal2" }));
      const aal2 = await request(server).get("/v1/me").set("Authorization", `Bearer ${token}`);
      expect(meResponseSchema.parse(aal2.body)).toMatchObject({ mfaRequired: false, memberships: [expect.objectContaining({ practiceId: world.tenants.C })] });
      const listed = await request(server).get(`/v1/practices/${world.tenants.C}/clients`).set("Authorization", `Bearer ${token}`);
      expect(listed.status).toBe(200);
    } finally {
      await world.db.query("delete from auth.mfa_factors where user_id = $1", [user.id]);
    }
  });

  it("doesn't ask for MFA from someone without a factor", async () => {
    const res = meResponseSchema.parse((await get("/v1/me", world.users.desk)).body);
    expect(res.mfaRequired).toBe(false);
  });
});

describe("tenant isolation through the API", () => {
  it("lets a practice member list their own clients", async () => {
    const res = await get(`/v1/practices/${world.tenants.A}/clients`, world.users.desk);
    expect(res.status).toBe(200);
    const ids = clientListResponseSchema.parse(res.body).clients.map((c) => c.id);
    expect(ids).toContain(world.ids.clientA);
    expect(ids).not.toContain(world.ids.clientB);
  });

  it("applies care-team scope from the database: a clinician sees only their clients", async () => {
    const own = clientListResponseSchema.parse((await get(`/v1/practices/${world.tenants.A}/clients`, world.users.clin1)).body);
    expect(own.clients.map((c) => c.id)).toContain(world.ids.clientA);
    const other = clientListResponseSchema.parse((await get(`/v1/practices/${world.tenants.A}/clients`, world.users.clin2)).body);
    expect(other.clients.map((c) => c.id)).not.toContain(world.ids.clientA);
  });

  it("treats another practice exactly like one that doesn't exist", async () => {
    const foreign = await get(`/v1/practices/${world.tenants.A}/clients`, world.users.ownerB);
    const missing = await get(`/v1/practices/${randomUUID()}/clients`, world.users.ownerB);
    expect(foreign.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(foreign.body.error.code).toBe("practice_not_found");
    expect(missing.body.error.code).toBe("practice_not_found");
    expect(JSON.stringify(foreign.body)).not.toContain(world.ids.clientA);
  });

  it("ignores tenant or role claims smuggled into the token", async () => {
    const token = await tokenFor(world.users.ownerB, {
      tenant_id: world.tenants.A,
      app_metadata: { tenant_id: world.tenants.A, roles: ["owner"] },
      user_role: "owner",
    });
    const res = await request(server)
      .get(`/v1/practices/${world.tenants.A}/clients`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(404);
  });

  it("can't read another practice even when the server-side check is skipped", async () => {
    // Straight to the database layer, as the API runs every request: RLS
    // still hides practice A from practice B's owner.
    const { Database } = await import("../src/db/database.js");
    const { pgliteConnector } = await import("./support.js");
    const database = new Database(pgliteConnector(world.db));
    const owner = { userId: world.users.ownerB.id, email: world.users.ownerB.email, aal: "aal1" as const, sessionId: null };
    const rows = await database.asUser(owner, async (sql) => {
      const clients = await sql.query("select id from kashcare.clients where tenant_id = $1", [world.tenants.A]);
      const listed = await sql.query("select id from kashcare.list_clients($1)", [world.tenants.A]);
      const who = await sql.query<{ role: string; uid: string }>("select current_user as role, auth.uid()::text as uid");
      return { clients: clients.rows, listed: listed.rows, who: who.rows[0] };
    });
    expect(rows.clients).toEqual([]);
    expect(rows.listed).toEqual([]);
    expect(rows.who).toEqual({ role: "authenticated", uid: world.users.ownerB.id });

    // The role and claims last only for that transaction.
    const after = await world.db.query<{ role: string; claims: string | null }>(
      "select current_user as role, nullif(current_setting('request.jwt.claims', true), '') as claims"
    );
    expect(after.rows[0]).toEqual({ role: "postgres", claims: null });
  });
});

describe("input validation", () => {
  it("rejects a bad practice id", async () => {
    const res = await get("/v1/practices/not-an-id/clients", world.users.desk);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_id");
  });

  it("rejects bad filters and names the field, not the value", async () => {
    const res = await get(`/v1/practices/${world.tenants.A}/clients?status=deleted`, world.users.desk);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({ code: "invalid_request", message: "Check these fields: status." });
    const long = await get(`/v1/practices/${world.tenants.A}/clients?search=${"q".repeat(81)}`, world.users.desk);
    expect(long.status).toBe(400);
    expect(long.body.error.message).not.toContain("qqqq");
  });

  it("searches within the caller's practice", async () => {
    const res = await get(`/v1/practices/${world.tenants.A}/clients?search=zzzz-no-match`, world.users.desk);
    expect(res.status).toBe(200);
    expect(res.body.clients).toEqual([]);
  });
});

describe("HTTP hardening", () => {
  it("sends security headers and a request id", async () => {
    const res = await get("/health");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("SAMEORIGIN");
    expect(res.headers["strict-transport-security"]).toMatch(/max-age=/);
    expect(res.headers["content-security-policy"]).toMatch(/default-src 'self'/);
    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("keeps a safe incoming request id and replaces an unsafe one", async () => {
    const kept = await request(server).get("/health").set("X-Request-Id", "trace-12345678");
    expect(kept.headers["x-request-id"]).toBe("trace-12345678");
    const replaced = await request(server).get("/health").set("X-Request-Id", "<script>");
    expect(replaced.headers["x-request-id"]).not.toBe("<script>");
  });

  it("allows the therapist app's origin and no other", async () => {
    const allowed = await request(server)
      .options("/v1/me")
      .set("Origin", APP_ORIGIN)
      .set("Access-Control-Request-Method", "GET")
      .set("Access-Control-Request-Headers", "authorization");
    expect(allowed.headers["access-control-allow-origin"]).toBe(APP_ORIGIN);
    expect(allowed.headers["access-control-allow-credentials"]).toBeUndefined();
    const denied = await request(server)
      .options("/v1/me")
      .set("Origin", "https://attacker.example")
      .set("Access-Control-Request-Method", "GET");
    expect(denied.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("returns errors in one shape for unknown routes", async () => {
    const res = await get("/v1/nothing-here", world.users.desk);
    expect(res.status).toBe(404);
    expect(apiErrorSchema.parse(res.body).error.requestId).toBeTruthy();
  });

  it("refuses oversized bodies", async () => {
    const res = await request(server)
      .post("/v1/me")
      .set("Authorization", `Bearer ${await tokenFor(world.users.desk)}`)
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ padding: "x".repeat(200_000) }));
    expect(res.status).toBe(413);
  });

  it("serves the OpenAPI document", async () => {
    const res = await get("/openapi.json");
    expect(res.status).toBe(200);
    expect(Object.keys(res.body.paths)).toEqual(
      expect.arrayContaining(["/health", "/health/ready", "/v1/me", "/v1/practices/{practiceId}/clients"])
    );
  });
});
