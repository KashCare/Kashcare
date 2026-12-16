import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

/**
 * Sign-in state for the app. Supabase Auth holds the session in the
 * browser; this context exposes only what screens need. It is written
 * against a small interface so tests can supply a fake.
 */
export type AuthSession = { accessToken: string; email: string | null; userId: string };

export type SignInResult = { ok: true } | { ok: false; reason: "invalid_credentials" | "email_not_confirmed" | "rate_limited" | "unavailable" };

export interface AuthAdapter {
  getSession(): Promise<AuthSession | null>;
  onChange(listener: (session: AuthSession | null) => void): () => void;
  signIn(email: string, password: string): Promise<SignInResult>;
  signOut(): Promise<void>;
}

export type AuthState = { status: "loading" } | { status: "signed_out" } | { status: "signed_in"; session: AuthSession };

type AuthContextValue = {
  state: AuthState;
  signIn: AuthAdapter["signIn"];
  signOut: () => Promise<void>;
  getAccessToken: () => Promise<string | null>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ adapter, children }: { adapter: AuthAdapter; children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: "loading" });

  useEffect(() => {
    let active = true;
    const apply = (session: AuthSession | null) => {
      if (active) setState(session ? { status: "signed_in", session } : { status: "signed_out" });
    };
    adapter.getSession().then(apply, () => apply(null));
    const unsubscribe = adapter.onChange(apply);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [adapter]);

  const signOut = useCallback(async () => {
    await adapter.signOut();
    setState({ status: "signed_out" });
  }, [adapter]);

  const getAccessToken = useCallback(async () => (await adapter.getSession())?.accessToken ?? null, [adapter]);

  const value = useMemo(
    () => ({ state, signIn: adapter.signIn.bind(adapter), signOut, getAccessToken }),
    [state, adapter, signOut, getAccessToken]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside <AuthProvider>");
  return value;
}
