
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/src/lib/supabase/client";
import PracticeSetupForm from "./practice-setup-form";

// With the KashCare database enabled, onboarding creates a practice through
// kashcare.create_tenant. Without it, the original workspace form is kept
// unchanged so existing environments keep working.
const TENANCY_ENABLED = process.env.NEXT_PUBLIC_KASHCARE_TENANCY === "v1";

export default function OnboardingPage() {
  const router = useRouter();

  const [practiceType, setPracticeType] = useState("individual");
  const [practiceName, setPracticeName] = useState("");
  const [country, setCountry] = useState("IN");
  const [currency, setCurrency] = useState("INR");
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [loading, setLoading] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [message, setMessage] = useState("");

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading || loggingOut) return;

    const normalizedPracticeName = practiceName.trim();
    if (!normalizedPracticeName) {
      setMessage("Enter an organisation or practice name to continue.");
      return;
    }

    setLoading(true);
    setMessage("");

    try {
      const supabase = createClient();
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError) {
        setMessage(authError.message);
        return;
      }

      if (!user) {
        setMessage("Your session has expired. Please sign in again.");
        router.replace("/login");
        return;
      }

      const { data, error } = await supabase.rpc("create_my_workspace", {
        workspace_name: normalizedPracticeName,
        workspace_type: practiceType,
        country,
        currency,
        timezone_name: timezone,
      });

      if (error) {
        setMessage(error.message);
        return;
      }

      if (!data) {
        setMessage("Workspace creation could not be confirmed.");
        return;
      }

      router.replace("/dashboard");
      router.refresh();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to set up your practice. Check your connection and try again."
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleLogout() {
    if (loggingOut) return;

    setLoggingOut(true);
    setMessage("");

    try {
      const { error } = await createClient().auth.signOut();
      if (error) {
        setMessage(error.message);
        return;
      }

      router.replace("/login");
      router.refresh();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to sign out. Check your connection and try again."
      );
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <main className="auth-shell">
      <aside className="auth-aside">
        <div className="auth-brand" aria-label="KashCare">
          <span className="auth-brand-mark" aria-hidden="true">K</span>
          <span>KashCare</span>
        </div>
        <div className="auth-aside-copy">
          <h1>A workspace shaped around you.</h1>
          <p>Set up the details that keep your practice organised.</p>
        </div>
        <p className="auth-brand-footer">Practice management, reimagined</p>
      </aside>
      <section className="auth-main" aria-label="Workspace setup">
        {TENANCY_ENABLED ? (
          <>
            <PracticeSetupForm />
            <p className="auth-footer">
              <button type="button" onClick={handleLogout} disabled={loggingOut} className="auth-link">
                {loggingOut ? "Signing out..." : "Sign out"}
              </button>
            </p>
            {message && (
              <p role="alert" className="auth-message auth-message-error">
                {message}
              </p>
            )}
          </>
        ) : (
        <div className="auth-card">
        <div className="auth-card-header">
          <div>
            <h2>Set up your workspace</h2>
            <p>
              Welcome to KashCare. Let&apos;s get your workspace ready.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="auth-form">
          <div className="auth-field">
            <label
              htmlFor="practice-type"
            >
              Workspace type
            </label>
            <select
              id="practice-type"
              name="practiceType"
              value={practiceType}
              onChange={(e) => setPracticeType(e.target.value)}
            >
              <option value="individual">Individual Practitioner</option>
              <option value="clinic">Clinic</option>
              <option value="school">School</option>
              <option value="college">College</option>
              <option value="university">University</option>
            </select>
          </div>

          <div className="auth-field">
            <label
              htmlFor="practice-name"
            >
              Organisation or practice name
            </label>
            <input
              id="practice-name"
              name="practiceName"
              required
              value={practiceName}
              onChange={(e) => setPracticeName(e.target.value)}
              placeholder="Enter your organisation name"
            />
          </div>

          <div className="auth-field">
            <label
              htmlFor="country"
            >
              Country
            </label>
            <select
              id="country"
              name="country"
              value={country}
              onChange={(e) => {
                setCountry(e.target.value);
                if (e.target.value === "IN") {
                  setCurrency("INR");
                  setTimezone("Asia/Kolkata");
                } else if (e.target.value === "US") {
                  setCurrency("USD");
                  setTimezone("America/New_York");
                } else if (e.target.value === "GB") {
                  setCurrency("GBP");
                  setTimezone("Europe/London");
                } else if (e.target.value === "CA") {
                  setCurrency("CAD");
                  setTimezone("America/Toronto");
                }
              }}
            >
              <option value="IN">India</option>
              <option value="US">United States</option>
              <option value="GB">United Kingdom</option>
              <option value="CA">Canada</option>
            </select>
          </div>

          <div className="auth-field">
            <label
              htmlFor="currency"
            >
              Currency
            </label>
            <input
              id="currency"
              name="currency"
              value={currency}
              readOnly
            />
          </div>

          <div className="auth-field">
            <label
              htmlFor="timezone"
            >
              Time zone
            </label>
            <input
              id="timezone"
              name="timezone"
              value={timezone}
              readOnly
            />
          </div>

          <button
            type="submit"
            disabled={loading || loggingOut}
            className="auth-button"
          >
            {loading ? "Creating workspace..." : "Create My Workspace"}
          </button>

          {message && (
            <p role="alert" className="auth-message auth-message-error">
              {message}
            </p>
          )}
        </form>
        <p className="auth-footer">
          <button type="button" onClick={handleLogout} disabled={loggingOut || loading} className="auth-link">
            {loggingOut ? "Signing out..." : "Sign out"}
          </button>
        </p>
      </div>
        )}
      </section>
    </main>
  );
}
