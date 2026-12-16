import type { ClientListResponse, MeResponse } from "@kashcare/shared";
import { vi } from "vitest";

import type { AuthAdapter, AuthSession, MfaFactor, SignInResult } from "@/auth/auth";
import { ApiRequestError, type ApiClient } from "@/lib/api";

export const SESSION: AuthSession = {
  accessToken: "header.payload.signature",
  email: "asha.fictional@example.test",
  userId: "8d6f3c1e-2b7a-4c39-9a51-0f4e2d7b6a10",
  aal: "aal1",
  needsMfa: false,
};

export const VALID_CODE = "123456";

type FakeAuthOptions = { signIn?: SignInResult; factors?: MfaFactor[]; mfaOnSignIn?: boolean };

export function fakeAuth(initial: AuthSession | null, options: FakeAuthOptions = {}) {
  let session = initial;
  let factors: MfaFactor[] = options.factors ?? [];
  const listeners = new Set<(s: AuthSession | null) => void>();
  const emit = () => listeners.forEach((listener) => listener(session));
  const result = options.signIn ?? { ok: true };

  const adapter = {
    getSession: vi.fn(async () => session),
    onChange: vi.fn((listener: (s: AuthSession | null) => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    }),
    signIn: vi.fn(async () => {
      if (result.ok) {
        session = { ...SESSION, needsMfa: options.mfaOnSignIn ?? false };
        emit();
      }
      return result;
    }),
    signOut: vi.fn(async () => {
      session = null;
      emit();
    }),
    mfa: {
      listFactors: vi.fn(async () => factors),
      verify: vi.fn(async (code: string) => {
        if (code !== VALID_CODE) return { ok: false as const, reason: "invalid_code" as const };
        session = session && { ...session, aal: "aal2", needsMfa: false };
        emit();
        return { ok: true as const };
      }),
      enroll: vi.fn(async () => {
        factors = [{ id: "factor-new", name: "Authenticator app", status: "unverified", createdAt: "2026-12-17T05:00:00Z" }];
        return { factorId: "factor-new", qrCode: "data:image/svg+xml;utf-8,<svg xmlns='http://www.w3.org/2000/svg'/>", secret: "FICTIONALSECRET234" };
      }),
      confirm: vi.fn(async (factorId: string, code: string) => {
        if (code !== VALID_CODE) return { ok: false as const, reason: "invalid_code" as const };
        factors = factors.map((f) => (f.id === factorId ? { ...f, status: "verified" as const } : f));
        return { ok: true as const };
      }),
      remove: vi.fn(async (factorId: string) => {
        factors = factors.filter((f) => f.id !== factorId);
        return { ok: true };
      }),
    },
  } satisfies AuthAdapter;
  return adapter;
}

export const CLINIC = {
  practiceId: "1c2b3a4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  practiceName: "Fictional Valley Clinic",
  practiceType: "clinic" as const,
  isDemo: false,
  roles: ["clinician" as const],
};
export const CAMPUS = {
  practiceId: "2d3c4b5a-6f7e-4b8c-9d0e-1f2a3b4c5d6e",
  practiceName: "Fictional Campus Wellbeing",
  practiceType: "campus" as const,
  isDemo: true,
  roles: ["campus_coordinator" as const],
};

export const meWith = (...memberships: MeResponse["memberships"]): MeResponse => ({
  user: { id: SESSION.userId, email: SESSION.email, aal: "aal1" },
  mfaRequired: false,
  memberships,
});
export const ME = meWith(CLINIC, CAMPUS);

export const CLIENTS: ClientListResponse = {
  clients: [
    {
      id: "3e4d5c6b-7a8f-4c9d-8e1f-2a3b4c5d6e7f",
      code: "KC-0001",
      name: "Fictional Meera",
      status: "active",
      clinicianId: null,
      clinicianName: "Dr Fictional Rao",
      nextSessionAt: "2026-12-18T05:30:00Z",
      lastSessionAt: "2026-12-11T05:30:00Z",
      therapyConsent: "granted",
    },
    {
      id: "4f5e6d7c-8b9a-4d0e-9f2a-3b4c5d6e7f80",
      code: "KC-0002",
      name: "Fictional Kabir",
      status: "active",
      clinicianId: null,
      clinicianName: null,
      nextSessionAt: null,
      lastSessionAt: null,
      therapyConsent: null,
    },
  ],
};

type Answer = unknown | ApiRequestError;

/** An API fake that answers by path. Each path takes a list of answers; the last one repeats. */
export function fakeApi(answers: Record<string, Answer[]> = {}) {
  const queues: Record<string, Answer[]> = { "v1/me": [ME], clients: [CLIENTS], ...answers };
  const get = vi.fn(async (...[path]: [path: string, schema: unknown, options?: { query?: Record<string, string | undefined> }]) => {
    const key = path === "v1/me" ? "v1/me" : path.endsWith("/clients") ? "clients" : path;
    const queue = queues[key];
    if (!queue) throw new ApiRequestError(404, "not_found", "Not found.");
    const next = queue.length > 1 ? queue.shift() : queue[0];
    if (next instanceof ApiRequestError) throw next;
    return next;
  });
  return { get } as unknown as ApiClient & { get: typeof get };
}
