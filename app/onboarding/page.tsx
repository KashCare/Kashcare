
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/src/lib/supabase/client";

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
      setMessage("Enter a practice or clinic name to continue.");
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

      router.replace("/");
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
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <div className="w-full max-w-xl rounded-2xl bg-white p-8 shadow-lg">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold text-slate-900">
              Set up your practice
            </h1>

            <p className="mt-2 text-slate-600">
              Welcome to KashCare. Let&apos;s get your workspace ready.
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut || loading}
            className="shrink-0 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {loggingOut ? "Signing out..." : "Sign out"}
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-8 space-y-5">
          <div>
            <label
              htmlFor="practice-type"
              className="mb-2 block text-sm font-medium"
            >
              Practice type
            </label>
            <select
              id="practice-type"
              name="practiceType"
              value={practiceType}
              onChange={(e) => setPracticeType(e.target.value)}
              className="w-full rounded-lg border p-3"
            >
              <option value="individual">Individual Practitioner</option>
              <option value="clinic">Clinic</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="practice-name"
              className="mb-2 block text-sm font-medium"
            >
              Practice or clinic name
            </label>
            <input
              id="practice-name"
              name="practiceName"
              required
              value={practiceName}
              onChange={(e) => setPracticeName(e.target.value)}
              placeholder="Enter your practice name"
              className="w-full rounded-lg border p-3"
            />
          </div>

          <div>
            <label
              htmlFor="country"
              className="mb-2 block text-sm font-medium"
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
              className="w-full rounded-lg border p-3"
            >
              <option value="IN">India</option>
              <option value="US">United States</option>
              <option value="GB">United Kingdom</option>
              <option value="CA">Canada</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="currency"
              className="mb-2 block text-sm font-medium"
            >
              Currency
            </label>
            <input
              id="currency"
              name="currency"
              value={currency}
              readOnly
              className="w-full rounded-lg border bg-slate-100 p-3"
            />
          </div>

          <div>
            <label
              htmlFor="timezone"
              className="mb-2 block text-sm font-medium"
            >
              Time zone
            </label>
            <input
              id="timezone"
              name="timezone"
              value={timezone}
              readOnly
              className="w-full rounded-lg border bg-slate-100 p-3"
            />
          </div>

          <button
            type="submit"
            disabled={loading || loggingOut}
            className="w-full rounded-lg bg-teal-700 p-3 font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {loading ? "Creating workspace..." : "Create My Workspace"}
          </button>

          {message && (
            <p role="alert" className="text-sm text-red-600">
              {message}
            </p>
          )}
        </form>
      </div>
    </main>
  );
}
