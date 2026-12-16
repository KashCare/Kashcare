"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { createClient } from "@/src/lib/supabase/client";

export default function ResetPasswordPage() {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [updated, setUpdated] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    if (password !== confirmation) {
      setError("The passwords do not match.");
      return;
    }

    setError("");
    setLoading(true);
    try {
      const { error } = await createClient().auth.updateUser({ password });
      if (error) setError(error.message);
      else setUpdated(true);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to update your password.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-shell">
      <aside className="auth-aside">
        <Link className="auth-brand" href="/" aria-label="KashCare home">
          <span className="auth-brand-mark" aria-hidden="true">K</span>
          <span>KashCare</span>
        </Link>
        <div className="auth-aside-copy">
          <h1>Security without friction.</h1>
          <p>Choose a strong password and return to your workspace.</p>
        </div>
        <p className="auth-brand-footer">Practice management, reimagined</p>
      </aside>
      <section className="auth-main" aria-label="Choose new password">
        <div className="auth-card">
          <div className="auth-card-header">
            <h2>Choose a new password</h2>
            <p>Use at least 8 characters for your new password.</p>
          </div>
          {updated ? (
            <p role="status" aria-live="polite" className="auth-message">
              Your password has been updated. You can now sign in with it.
            </p>
          ) : (
            <form onSubmit={handleSubmit} className="auth-form">
              <div className="auth-field">
                <label htmlFor="password">New password</label>
                <input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} />
              </div>
              <div className="auth-field">
                <label htmlFor="password-confirmation">Confirm new password</label>
                <input id="password-confirmation" name="passwordConfirmation" type="password" autoComplete="new-password" minLength={8} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
              </div>
              {error && <p role="alert" className="auth-message auth-message-error">{error}</p>}
              <button type="submit" disabled={loading} className="auth-button">
                {loading ? "Updating password..." : "Update password"}
              </button>
            </form>
          )}
          <p className="auth-footer"><Link href="/login" className="auth-link">Return to sign in</Link></p>
        </div>
      </section>
    </main>
  );
}
