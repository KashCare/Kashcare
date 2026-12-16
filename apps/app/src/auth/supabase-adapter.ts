import { AuthClient, type AuthError, type Session } from "@supabase/auth-js";

import type { AuthAdapter, AuthSession, CodeResult, MfaFactor } from "./auth";

/** The `aal` claim of an access token (read only to pick the right screen; the API verifies tokens). */
function aalOf(accessToken: string): "aal1" | "aal2" {
  try {
    const payload = JSON.parse(atob(accessToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))) as { aal?: unknown };
    return payload.aal === "aal2" ? "aal2" : "aal1";
  } catch {
    return "aal1";
  }
}

export function toAuthSession(session: Session | null): AuthSession | null {
  if (!session) return null;
  const aal = aalOf(session.access_token);
  const hasVerifiedFactor = (session.user.factors ?? []).some((factor) => factor.status === "verified");
  return {
    accessToken: session.access_token,
    email: session.user.email ?? null,
    userId: session.user.id,
    aal,
    needsMfa: aal === "aal1" && hasVerifiedFactor,
  };
}

/**
 * Supabase returns the QR code as an SVG data URI that isn't percent-encoded;
 * characters such as "#" in it would cut the image short. Encode it.
 */
export function safeQrCode(value: string): string {
  const match = /^data:image\/svg\+xml(;[^,]*)?,(.*)$/s.exec(value);
  if (!match || /;base64/i.test(match[1] ?? "")) return value;
  let svg = match[2];
  try {
    svg = decodeURIComponent(svg);
  } catch {
    // Not encoded at all: use as is.
  }
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function codeFailure(error: AuthError): CodeResult {
  if (error.status === 429) return { ok: false, reason: "rate_limited" };
  if (error.code === "mfa_verification_failed" || error.code === "mfa_challenge_expired" || error.status === 422 || error.status === 400) {
    return { ok: false, reason: "invalid_code" };
  }
  return { ok: false, reason: "unavailable" };
}

/**
 * Supabase Auth, used for sign-in only. The app depends on the auth client
 * alone (not supabase-js), so it has no way to query tables or call database
 * functions: all data goes through the API.
 */
export function supabaseAuthAdapter(url: string, publishableKey: string): AuthAdapter {
  const projectRef = new URL(url).hostname.split(".")[0];
  const auth = new AuthClient({
    url: `${url}/auth/v1`,
    headers: { apikey: publishableKey, Authorization: `Bearer ${publishableKey}` },
    // Same key supabase-js uses, so a session survives a later switch of client.
    storageKey: `sb-${projectRef}-auth-token`,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: "pkce",
  });

  const listFactors = async (): Promise<MfaFactor[]> => {
    const { data, error } = await auth.mfa.listFactors();
    if (error) throw error;
    return data.all
      .filter((factor) => factor.factor_type === "totp")
      .map((factor) => ({
        id: factor.id,
        name: factor.friendly_name ?? null,
        status: factor.status === "verified" ? "verified" : "unverified",
        createdAt: factor.created_at,
      }));
  };

  return {
    async getSession() {
      const { data } = await auth.getSession();
      return toAuthSession(data.session);
    },
    onChange(listener) {
      // Don't call other auth methods inside this callback (it holds a lock).
      const { data } = auth.onAuthStateChange((_event, session) => listener(toAuthSession(session)));
      return () => data.subscription.unsubscribe();
    },
    async signIn(email, password) {
      const { error } = await auth.signInWithPassword({ email, password });
      if (!error) return { ok: true };
      if (error.code === "invalid_credentials") return { ok: false, reason: "invalid_credentials" };
      if (error.code === "email_not_confirmed") return { ok: false, reason: "email_not_confirmed" };
      if (error.status === 429) return { ok: false, reason: "rate_limited" };
      return { ok: false, reason: "unavailable" };
    },
    async signOut() {
      await auth.signOut();
    },
    mfa: {
      listFactors,
      async verify(code) {
        const factor = (await listFactors().catch(() => [])).find((f) => f.status === "verified");
        if (!factor) return { ok: false, reason: "unavailable" };
        const { error } = await auth.mfa.challengeAndVerify({ factorId: factor.id, code });
        return error ? codeFailure(error) : { ok: true };
      },
      async enroll() {
        for (const factor of await listFactors()) {
          if (factor.status === "unverified") await auth.mfa.unenroll({ factorId: factor.id });
        }
        const { data, error } = await auth.mfa.enroll({ factorType: "totp", friendlyName: "Authenticator app" });
        if (error) throw error;
        return { factorId: data.id, qrCode: safeQrCode(data.totp.qr_code), secret: data.totp.secret };
      },
      async confirm(factorId, code) {
        const { error } = await auth.mfa.challengeAndVerify({ factorId, code });
        return error ? codeFailure(error) : { ok: true };
      },
      async remove(factorId) {
        const { error } = await auth.mfa.unenroll({ factorId });
        if (!error) await auth.refreshSession();
        return { ok: !error };
      },
    },
  };
}
