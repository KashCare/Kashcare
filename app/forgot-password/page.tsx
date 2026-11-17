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
      const { error } = await createClient().auth.resetPasswordForEmail(
        email.trim(),
        {
          redirectTo: new URL(
            "/auth/callback?next=/reset-password",
            window.location.origin
          ).toString(),
        }
      );

      if (error) {
        setError(error.message);
        return;
      }

      setSent(true);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Unable to send a reset link. Check your connection and try again."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-xl">
        <h1 className="text-3xl font-bold text-teal-700">Reset your password</h1>
        <p className="mt-2 text-sm text-slate-500">
          Enter your email address and we&apos;ll send a password reset link if
          an eligible account exists.
        </p>

        {sent ? (
          <p role="status" aria-live="polite" className="mt-6 rounded-lg bg-teal-50 p-4 text-sm text-teal-800">
            If an account matches that address, a password reset link will
            arrive by email.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="mt-8 space-y-5">
            <div>
              <label
                htmlFor="email"
                className="mb-2 block text-sm font-medium text-slate-700"
              >
                Email address
              </label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="w-full rounded-lg border border-slate-300 px-4 py-3 outline-none focus:border-teal-600"
                placeholder="you@example.com"
              />
            </div>

            {error && (
              <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-teal-700 py-3 font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {loading ? "Sending link..." : "Send reset link"}
            </button>
          </form>
        )}

        <p className="mt-6 text-center text-sm text-slate-500">
          Remembered your password?{" "}
          <Link
            href="/login"
            className="font-semibold text-teal-700 hover:underline"
          >
            Sign in
          </Link>
        </p>
      </div>
    </main>
  );
}
