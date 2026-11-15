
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
  const [message, setMessage] = useState("");

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setMessage("");

    const supabase = createClient();

    const { data: { user }, error: authError } =
      await supabase.auth.getUser();

    if (authError || !user) {
      setMessage("Please log in again.");
      setLoading(false);
      router.push("/login");
      return;
    }

    const { data, error } = await supabase.rpc(
      "create_my_workspace",
      {
        workspace_name: practiceName,
        workspace_type: practiceType,
        country,
        currency,
        timezone_name: timezone,
      }
    );

    setLoading(false);

    if (error) {
      setMessage(error.message);
      return;
    }

    if (!data) {
      setMessage("Workspace creation could not be confirmed.");
      return;
    }

    router.push("/");
    router.refresh();
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <div className="w-full max-w-xl rounded-2xl bg-white p-8 shadow-lg">
        <h1 className="text-3xl font-bold text-slate-900">
          Set up your practice
        </h1>

        <p className="mt-2 text-slate-600">
          Welcome to KashCare. Let&apos;s get your workspace ready.
        </p>

        <form onSubmit={handleSubmit} className="mt-8 space-y-5">
          <div>
            <label className="mb-2 block text-sm font-medium">
              Practice type
            </label>
            <select
              value={practiceType}
              onChange={(e) => setPracticeType(e.target.value)}
              className="w-full rounded-lg border p-3"
            >
              <option value="individual">Individual Practitioner</option>
              <option value="clinic">Clinic</option>
            </select>
          </div>

          <div>
            <label className="mb-2 block text-sm font-medium">
              Practice or clinic name
            </label>
            <input
              required
              value={practiceName}
              onChange={(e) => setPracticeName(e.target.value)}
              placeholder="Enter your practice name"
              className="w-full rounded-lg border p-3"
            />
          </div>

          <div>
            <label className="mb-2 block text-sm font-medium">
              Country
            </label>
            <select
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
            <label className="mb-2 block text-sm font-medium">
              Currency
            </label>
            <input
              value={currency}
              readOnly
              className="w-full rounded-lg border bg-slate-100 p-3"
            />
          </div>

          <div>
            <label className="mb-2 block text-sm font-medium">
              Time zone
            </label>
            <input
              value={timezone}
              readOnly
              className="w-full rounded-lg border bg-slate-100 p-3"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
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
