import { AuthClient, type Session } from "@supabase/auth-js";

import type { AuthAdapter, AuthSession } from "./auth";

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

  const toSession = (session: Session | null): AuthSession | null =>
    session ? { accessToken: session.access_token, email: session.user.email ?? null, userId: session.user.id } : null;

  return {
    async getSession() {
      const { data } = await auth.getSession();
      return toSession(data.session);
    },
    onChange(listener) {
      const { data } = auth.onAuthStateChange((_event, session) => listener(toSession(session)));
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
  };
}
