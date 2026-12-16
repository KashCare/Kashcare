"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/src/lib/supabase/client";
import { recordLogin } from "./actions";

function getSafeReturnTo() {
  const candidate = new URLSearchParams(window.location.search).get("next");
  if (!candidate) return "/dashboard";

  try {
    const destination = new URL(candidate, window.location.origin);
    if (destination.origin === window.location.origin) {
      return `${destination.pathname}${destination.search}${destination.hash}`;
    }
  } catch {
    return "/dashboard";
  }

  return "/dashboard";
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const supabase = createClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;

    setError("");
    setLoading(true);

    try {
      if (
        email.trim().toLowerCase() === "demo@kashcare.app" &&
        password === "Demo@1234"
      ) {
        const demoResponse = await fetch("/api/demo-login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: email.trim(), password }),
        });

        if (!demoResponse.ok) {
          setError("The local demo login is unavailable.");
          return;
        }

        router.replace("/dashboard");
        router.refresh();
        return;
      }

      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        setError(error.message);
        return;
      }

      await recordLogin();
      router.replace(getSafeReturnTo());
      router.refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to sign in.");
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
          <h1>Better practice. Better care.</h1>
          <p>A considered workspace for mental healthcare, schools, colleges and universities.</p>
        </div>
        <p className="auth-brand-footer">Practice management, reimagined</p>
      </aside>

      <section className="auth-main" aria-label="Sign in">
        <div className="auth-card">
          <div className="auth-card-header">
            <h2>Welcome back</h2>
            <p>Sign in to your KashCare account.</p>
          </div>

          <div className="auth-message auth-demo-credentials">
            Local dashboard demo<br />
            <strong>demo@kashcare.app</strong><br />
            <strong>Demo@1234</strong>
          </div>

          <form onSubmit={handleLogin} className="auth-form">
            <div className="auth-field">
              <label htmlFor="email">Email address</label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
              />
            </div>

            <div className="auth-field">
              <div className="auth-label-row">
                <label htmlFor="password">Password</label>
                <Link href="/forgot-password" className="auth-link">Forgot password?</Link>
              </div>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Enter your password"
              />
            </div>

            {(error || searchParams.get("error") === "callback") && (
              <p role="alert" className="auth-message auth-message-error">
                {error || "We couldn't verify that link. Please try signing in or request a new email."}
              </p>
            )}

            <button type="submit" disabled={loading} className="auth-button">
              {loading ? "Signing in..." : "Sign in"}
            </button>
          </form>

          <p className="auth-footer">
            Don&apos;t have an account?{" "}
            <Link href="/signup" className="auth-link">Create account</Link>
          </p>
          <p className="kc-credit">A Kashsam Data Solutions product</p>
        </div>
      </section>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<main className="auth-shell"><p>Loading sign-in...</p></main>}>
      <LoginForm />
    </Suspense>
  );
}
