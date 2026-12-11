"use client";

import { useActionState } from "react";
import { acceptInvitation, type AcceptState } from "./actions";

export default function AcceptForm({ token }: { token: string }) {
  const [state, formAction, pending] = useActionState<AcceptState, FormData>(acceptInvitation, {});
  return (
    <form action={formAction} className="auth-form">
      <input type="hidden" name="token" value={token} />
      <div className="auth-field">
        <label htmlFor="invite-full-name">
          Your name <span className="auth-optional">(as colleagues should see it)</span>
        </label>
        <input id="invite-full-name" name="fullName" autoComplete="name" maxLength={120} />
      </div>
      <button type="submit" className="auth-button" disabled={pending} aria-busy={pending || undefined}>
        {pending ? "Joining…" : "Accept invitation"}
      </button>
      {state.message && (
        <p role="alert" className="auth-message auth-message-error">
          {state.message}
        </p>
      )}
    </form>
  );
}
