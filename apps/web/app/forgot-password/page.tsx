"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { createClient } from "@/src/lib/supabase/client";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    setError("");
    setLoading(true);

    try {
      const { error } = await createClient().auth.resetPasswordForEmail(email.trim(), {
        redirectTo: new URL("/auth/callback?next=/reset-password", window.location.origin).toString(),
      });
      if (error) setError(error.message);
      else setSent(true);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to send a reset link.");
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
          <h1>Thoughtful support, at every step.</h1>
          <p>Return to your workspace securely.</p>
        </div>
        <p className="auth-brand-footer">Practice management, reimagined</p>
      </aside>
      <section className="auth-main" aria-label="Reset password">
        <div className="auth-card">
          <div className="auth-card-header">
            <h2>Reset your password</h2>
            <p>Enter your email address to receive a reset link.</p>
          </div>
          {sent ? (
            <p role="status" aria-live="polite" className="auth-message">
              If an account matches that address, a password reset link will arrive by email.
            </p>
          ) : (
            <form onSubmit={handleSubmit} className="auth-form">
              <div className="auth-field">
                <label htmlFor="email">Email address</label>
                <input id="email" name="email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" />
              </div>
              {error && <p role="alert" className="auth-message auth-message-error">{error}</p>}
              <button type="submit" disabled={loading} className="auth-button">
                {loading ? "Sending link..." : "Send reset link"}
              </button>
            </form>
          )}
          <p className="auth-footer">
            Remembered your password? <Link href="/login" className="auth-link">Sign in</Link>
          </p>
        </div>
      </section>
    </main>
  );
}
