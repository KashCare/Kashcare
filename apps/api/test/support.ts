/**
 * Test support: the real API on an in-memory Postgres (PGlite) with every
 * KashCare migration applied, and access tokens signed by a key made for the
 * test run. Nothing here touches a live database or Supabase project.
 */
import type { PGlite } from "@electric-sql/pglite";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTPayload } from "jose";
import { randomUUID } from "node:crypto";

import { createApp } from "../src/app.js";
import { TokenVerifier } from "../src/auth/token-verifier.js";
import { silenceLogs } from "../src/common/log.js";
import type { ApiConfig } from "../src/config.js";
import { Database, type Connection, type Connector } from "../src/db/database.js";

export const ISSUER = "https://fictional-test-project.supabase.co/auth/v1";
export const APP_ORIGIN = "http://localhost:5180";

export const testConfig: ApiConfig = {
  nodeEnv: "test",
  port: 0,
  databaseUrl: "postgres://pglite",
  dbPoolMax: 1,
  supabaseUrl: "https://fictional-test-project.supabase.co",
  appOrigins: [APP_ORIGIN],
  docs: true,
  trustProxy: false,
  paymentGateway: "mock",
  gatewaySecret: "fictional-test-gateway-secret-0123456789",
  messaging: "mock",
  // Tests run the reminder job by hand.
  reminderIntervalSeconds: 0,
};

/**
 * One PGlite session behind the same Connector interface the pg pool
 * implements. Requests take turns, like a pool of size one.
 */
export function pgliteConnector(db: PGlite): Connector {
  let queue: Promise<void> = Promise.resolve();
  return {
    async connect(): Promise<Connection> {
      let release!: () => void;
      const turn = new Promise<void>((resolve) => (release = resolve));
      const previous = queue;
      queue = previous.then(() => turn);
      await previous;
      return {
        query: async (text, params) => ({ rows: (await db.query(text, params as unknown[])).rows as never[] }),
        release: () => release(),
      };
    },
    end: async () => undefined,
  };
}

export async function signingKeys() {
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "test-key", alg: "ES256", use: "sig" };
  const verifier = new TokenVerifier(createLocalJWKSet({ keys: [jwk] }), ISSUER);
  const sign = (claims: JWTPayload, options: { expiresIn?: string; issuer?: string; audience?: string } = {}) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: "ES256", kid: "test-key" })
      .setIssuer(options.issuer ?? ISSUER)
      .setAudience(options.audience ?? "authenticated")
      .setIssuedAt()
      .setExpirationTime(options.expiresIn ?? "5m")
      .sign(privateKey);
  return { verifier, sign };
}

export type TestUser = { id: string; email: string };

/** A Supabase-shaped access token for `user`. */
export function userClaims(user: TestUser, extra: JWTPayload = {}): JWTPayload {
  return {
    sub: user.id,
    email: user.email,
    role: "authenticated",
    aal: "aal1",
    session_id: randomUUID(),
    is_anonymous: false,
    ...extra,
  };
}

export async function startApi(
  db: PGlite,
  verifier: TokenVerifier,
  overrides: { rateLimit?: number; connector?: Connector; config?: Partial<ApiConfig> } = {}
) {
  silenceLogs(true);
  const database = new Database(overrides.connector ?? pgliteConnector(db));
  const app = await createApp({ config: { ...testConfig, ...overrides.config }, database, verifier, logger: false, rateLimit: overrides.rateLimit });
  await app.init();
  return { app, database, server: app.getHttpServer() };
}
