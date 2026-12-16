import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

/**
 * Sign-in state for the app. Supabase Auth holds the session in the
 * browser; this context exposes only what screens need. It is written
 * against a small interface so tests can supply a fake.
 */
export type AuthSession = {
  accessToken: string;
  email: string | null;
  userId: string;
  aal: "aal1" | "aal2";
  /** Signed in with a password, but has an authenticator app that must be used too. */
  needsMfa: boolean;
};

export type SignInResult =
  | { ok: true }
  | { ok: false; reason: "invalid_credentials" | "email_not_confirmed" | "rate_limited" | "unavailable" };

export type CodeResult = { ok: true } | { ok: false; reason: "invalid_code" | "rate_limited" | "unavailable" };

export type MfaFactor = { id: string; name: string | null; status: "verified" | "unverified"; createdAt: string };

export type TotpEnrollment = { factorId: string; qrCode: string; secret: string };

export interface MfaAdapter {
  listFactors(): Promise<MfaFactor[]>;
  /** Second sign-in step with the user's authenticator app. */
  verify(code: string): Promise<CodeResult>;
  /** Starts adding an authenticator app; removes any half-finished attempt first. */
  enroll(): Promise<TotpEnrollment>;
  /** Finishes adding it with a code from the app. */
  confirm(factorId: string, code: string): Promise<CodeResult>;
  remove(factorId: string): Promise<{ ok: boolean }>;
}

export interface AuthAdapter {
  getSession(): Promise<AuthSession | null>;
  onChange(listener: (session: AuthSession | null) => void): () => void;
  signIn(email: string, password: string): Promise<SignInResult>;
  signOut(): Promise<void>;
  mfa: MfaAdapter;
}

/** Why the user was signed out without asking to be. */
export type SignedOutNotice = "idle" | "expired";

export type AuthState =
  | { status: "loading" }
  | { status: "signed_out"; notice?: SignedOutNotice }
  | { status: "needs_mfa"; session: AuthSession }
  | { status: "signed_in"; session: AuthSession };

type AuthContextValue = {
  state: AuthState;
  signIn: AuthAdapter["signIn"];
  signOut: (notice?: SignedOutNotice) => Promise<void>;
  getAccessToken: () => Promise<string | null>;
  mfa: MfaAdapter;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const stateFor = (session: AuthSession): AuthState =>
  session.needsMfa ? { status: "needs_mfa", session } : { status: "signed_in", session };

export function AuthProvider({ adapter, children }: { adapter: AuthAdapter; children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: "loading" });

  useEffect(() => {
    let active = true;
    const apply = (session: AuthSession | null) => {
      if (!active) return;
      // Keep the reason for a sign-out we started ourselves.
      setState((previous) => (session ? stateFor(session) : previous.status === "signed_out" ? previous : { status: "signed_out" }));
    };
    adapter.getSession().then(apply, () => apply(null));
    const unsubscribe = adapter.onChange(apply);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [adapter]);

  const signOut = useCallback(
    async (notice?: SignedOutNotice) => {
      setState({ status: "signed_out", notice });
      await adapter.signOut().catch(() => undefined);
    },
    [adapter]
  );

  const getAccessToken = useCallback(async () => {
    const session = await adapter.getSession();
    return session && !session.needsMfa ? session.accessToken : null;
  }, [adapter]);

  const value = useMemo(
    () => ({ state, signIn: adapter.signIn.bind(adapter), signOut, getAccessToken, mfa: adapter.mfa }),
    [state, adapter, signOut, getAccessToken]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside <AuthProvider>");
  return value;
}
