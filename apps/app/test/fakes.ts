import type { MeResponse } from "@kashcare/shared";
import { vi } from "vitest";

import type { AuthAdapter, AuthSession, SignInResult } from "@/auth/auth";
import { ApiRequestError, type ApiClient } from "@/lib/api";

export const SESSION: AuthSession = { accessToken: "header.payload.signature", email: "asha.fictional@example.test", userId: "8d6f3c1e-2b7a-4c39-9a51-0f4e2d7b6a10" };

export function fakeAuth(initial: AuthSession | null, result: SignInResult = { ok: true }) {
  let session = initial;
  const listeners = new Set<(s: AuthSession | null) => void>();
  const adapter = {
    getSession: vi.fn(async () => session),
    onChange: vi.fn((listener: (s: AuthSession | null) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }),
    signIn: vi.fn(async () => {
      if (result.ok) {
        session = SESSION;
        listeners.forEach((listener) => listener(session));
      }
      return result;
    }),
    signOut: vi.fn(async () => {
      session = null;
      listeners.forEach((listener) => listener(null));
    }),
  } satisfies AuthAdapter;
  return adapter;
}

export const ME: MeResponse = {
  user: { id: SESSION.userId, email: SESSION.email, aal: "aal1" },
  memberships: [
    {
      practiceId: "1c2b3a4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
      practiceName: "Fictional Valley Clinic",
      practiceType: "clinic",
      isDemo: false,
      roles: ["clinician"],
    },
    {
      practiceId: "2d3c4b5a-6f7e-4b8c-9d0e-1f2a3b4c5d6e",
      practiceName: "Fictional Demo Practice",
      practiceType: "solo",
      isDemo: true,
      roles: ["owner", "clinician"],
    },
  ],
};

export function fakeApi(responses: Array<MeResponse | ApiRequestError>) {
  const queue = [...responses];
  const get = vi.fn(async () => {
    const next = queue.length > 1 ? queue.shift()! : queue[0];
    if (next instanceof ApiRequestError) throw next;
    return next;
  });
  return { get } as unknown as ApiClient & { get: typeof get };
}
