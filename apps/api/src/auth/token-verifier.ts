import { createRemoteJWKSet, errors as joseErrors, jwtVerify, type JWTVerifyGetKey } from "jose";

import type { Identity } from "../db/database.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Why a token was refused. Stable codes; returned to the client as-is. */
export type TokenProblem = "token_expired" | "token_invalid" | "token_not_a_user";

export class TokenError extends Error {
  constructor(readonly code: TokenProblem) {
    super(code);
    this.name = "TokenError";
  }
}

/**
 * Verifies Supabase Auth access tokens against the project's published
 * signing keys (JWKS). Only asymmetric keys are accepted (ES256, RS256): the
 * API holds no shared secret that could also mint tokens.
 */
export class TokenVerifier {
  constructor(
    private readonly getKey: JWTVerifyGetKey,
    private readonly issuer: string
  ) {}

  static forSupabase(supabaseUrl: string): TokenVerifier {
    const base = supabaseUrl.replace(/\/+$/, "");
    const jwks = createRemoteJWKSet(new URL(`${base}/auth/v1/.well-known/jwks.json`), {
      cooldownDuration: 30_000,
      cacheMaxAge: 10 * 60_000,
    });
    return new TokenVerifier(jwks, `${base}/auth/v1`);
  }

  async verify(token: string): Promise<Identity> {
    let payload;
    try {
      ({ payload } = await jwtVerify(token, this.getKey, {
        issuer: this.issuer,
        audience: "authenticated",
        algorithms: ["ES256", "RS256"],
        requiredClaims: ["sub", "exp", "iat"],
        clockTolerance: 5,
      }));
    } catch (error) {
      throw new TokenError(error instanceof joseErrors.JWTExpired ? "token_expired" : "token_invalid");
    }
    // Only real, signed-in people. Anonymous Supabase sessions and any other
    // role (service_role, anon) are refused.
    if (payload.role !== "authenticated" || payload.is_anonymous === true) throw new TokenError("token_not_a_user");
    if (typeof payload.sub !== "string" || !UUID.test(payload.sub)) throw new TokenError("token_invalid");
    return {
      userId: payload.sub,
      email: typeof payload.email === "string" && payload.email ? payload.email : null,
      aal: payload.aal === "aal2" ? "aal2" : "aal1",
      sessionId: typeof payload.session_id === "string" ? payload.session_id : null,
    };
  }
}
