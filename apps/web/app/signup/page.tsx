"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/src/lib/supabase/client";
import { Icon, LeafMark, type IconName } from "../components/home/icons";
import "./signup.css";

type AccountType = "practitioner" | "clinic_owner" | "school_admin" | "college_admin" | "university_admin";

const accountTypes: { value: AccountType; label: string; hint: string; icon: IconName }[] = [
  { value: "practitioner", label: "Individual practitioner", hint: "Therapist, counsellor, psychologist or psychiatrist", icon: "clients" },
  { value: "clinic_owner", label: "Clinic owner", hint: "A practice with a team of practitioners", icon: "team" },
  { value: "school_admin", label: "School administrator", hint: "Student wellbeing for a school", icon: "school" },
  { value: "college_admin", label: "College administrator", hint: "Counselling and student services", icon: "school" },
  { value: "university_admin", label: "University administrator", hint: "Campus-wide wellbeing teams", icon: "school" },
];

type Step = "type" | "details" | "done";

function passwordLevel(pw: string) {
  if (!pw) return 0;
  let score = 0;
  if (pw.length >= 8) score++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
  if (/\d/.test(pw) || /[^A-Za-z0-9]/.test(pw)) score++;
  return Math.max(1, score);
}

const strengthLabel = ["", "Weak", "Okay", "Strong"];

export default function SignupPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("type");
  const [accountType, setAccountType] = useState<AccountType>("practitioner");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [nameError, setNameError] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const isFirstRender = useRef(true);

  // Move focus to the new step's heading so keyboard and screen reader users follow along.
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [step]);

  const selected = accountTypes.find((t) => t.value === accountType)!;
  const level = passwordLevel(password);

  async function handleSignup(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;

    const normalizedName = name.trim();
    if (!normalizedName) {
      setNameError("Enter your full name to continue.");
      return;
    }

    setNameError("");
    setLoading(true);
    setError("");

    try {
      const supabase = createClient();
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: { full_name: normalizedName, account_type: accountType },
          emailRedirectTo: new URL("/auth/callback?next=/onboarding", window.location.origin).toString(),
        },
      });

      if (signUpError) {
        setError(signUpError.message);
        return;
      }

      if (data.session) {
        router.replace("/onboarding");
        router.refresh();
        return;
      }

      setStep("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create your account.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="su">
      <header className="su-bar">
        <div className="su-bar__inner">
          <Link className="su-logo" href="/" aria-label="KashCare home">
            <span className="su-logo__mark"><LeafMark /></span>
            KashCare
          </Link>
          <p className="su-bar__aside">
            <span className="su-bar__prompt">Already have an account?</span>
            <Link href="/login">Sign in</Link>
          </p>
        </div>
      </header>

      <div className="su-layout">
        <aside className="su-aside" aria-label="Why KashCare">
          <div className="su-aside__inner">
            <span className="su-eyebrow"><span className="su-eyebrow__dot" />Get started with KashCare</span>
            <h2>Run your practice <span>with less admin.</span></h2>
            <p className="su-aside__lead">
              Bookings, payments and WhatsApp follow-ups in one calm workspace,
              made for mental healthcare in India.
            </p>
            <ul className="su-perks">
              <li><span className="su-perks__icon"><Icon name="calendar" /></span>Clients book themselves</li>
              <li><span className="su-perks__icon"><Icon name="rupee" /></span>UPI payments, tracked per session</li>
              <li><span className="su-perks__icon su-perks__icon--wa"><Icon name="whatsapp" /></span>Reminders sent on WhatsApp</li>
              <li><span className="su-perks__icon"><Icon name="shield" /></span>Built with privacy in mind</li>
            </ul>
            <div className="su-preview" aria-hidden="true">
              <span className="su-preview__icon"><Icon name="calendar" /></span>
              <span><strong>Session booked</strong><small>Sample · Thu, 5:00 PM</small></span>
            </div>
          </div>
        </aside>

        <main className="su-main">
          <div className="su-card">
            {step !== "done" && (
              <>
                <p className="su-card__step">Step {step === "type" ? 1 : 2} of 2</p>
                <h1 ref={headingRef} tabIndex={-1}>
                  {step === "type" ? "Create your account" : "Your details"}
                </h1>
                <p className="su-card__sub">
                  {step === "type"
                    ? "Tell us who you are. It takes about a minute."
                    : `Signing up as ${selected.label.toLowerCase()}.`}
                </p>
                <div
                  className="su-progress"
                  role="progressbar"
                  aria-label="Sign-up progress"
                  aria-valuemin={1}
                  aria-valuemax={2}
                  aria-valuenow={step === "type" ? 1 : 2}
                >
                  <span className="is-done" />
                  <span className={step === "details" ? "is-done" : undefined} />
                </div>
              </>
            )}

            {step === "type" && (
              <form
                className="su-panel"
                onSubmit={(e) => {
                  e.preventDefault();
                  setStep("details");
                }}
              >
                <fieldset className="su-choices">
                  <legend>I am signing up as</legend>
                  {accountTypes.map((t) => (
                    <label className="su-choice" key={t.value}>
                      <input
                        type="radio"
                        name="accountType"
                        value={t.value}
                        checked={accountType === t.value}
                        onChange={() => setAccountType(t.value)}
                      />
                      <span className="su-choice__icon"><Icon name={t.icon} /></span>
                      <span className="su-choice__text">
                        <strong>{t.label}</strong>
                        <small>{t.hint}</small>
                      </span>
                      <span className="su-choice__radio" aria-hidden="true" />
                    </label>
                  ))}
                </fieldset>

                <div className="su-nav su-nav--end">
                  <button type="submit" className="su-btn su-btn--primary">
                    Continue <Icon name="arrow" className="su-btn__arrow" />
                  </button>
                </div>
              </form>
            )}

            {step === "details" && (
              <form className="su-panel" onSubmit={handleSignup}>
                {error && (
                  <div className="su-alert" role="alert">
                    <Icon name="alert" className="su-icon" />
                    <span>{error}</span>
                  </div>
                )}

                <label className="su-field">
                  Full name
                  <input
                    className="su-input"
                    name="name"
                    required
                    autoComplete="name"
                    autoFocus
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (nameError) setNameError("");
                    }}
                    placeholder="e.g. Dr. Ananya Sharma"
                    aria-invalid={nameError ? true : undefined}
                    aria-describedby={nameError ? "name-error" : undefined}
                    disabled={loading}
                  />
                  {nameError && <span id="name-error" className="su-field__hint su-field__hint--error">{nameError}</span>}
                </label>

                <label className="su-field">
                  Work email
                  <input
                    className="su-input"
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                    inputMode="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@yourpractice.com"
                    disabled={loading}
                  />
                </label>

                <div className="su-field">
                  <label htmlFor="password">Password</label>
                  <div className="su-input-wrap">
                    <input
                      id="password"
                      className="su-input su-input--with-btn"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 8 characters"
                      aria-describedby="password-hint"
                      disabled={loading}
                    />
                    <button
                      type="button"
                      className="su-reveal"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-pressed={showPassword}
                      aria-controls="password"
                    >
                      {showPassword ? "Hide" : "Show"}
                    </button>
                  </div>
                  <div className="su-strength" data-level={level} aria-hidden="true">
                    <span /><span /><span />
                  </div>
                  <span id="password-hint" className="su-field__hint" aria-live="polite">
                    {password ? `Strength: ${strengthLabel[level]}` : "Use 8 or more characters with a mix of letters and numbers."}
                  </span>
                </div>

                <div className="su-nav">
                  <button
                    type="button"
                    className="su-btn su-btn--ghost"
                    onClick={() => {
                      setError("");
                      setStep("type");
                    }}
                    disabled={loading}
                  >
                    Back
                  </button>
                  <button type="submit" className="su-btn su-btn--primary" disabled={loading} aria-busy={loading}>
                    {loading ? (
                      <><span className="su-spinner" aria-hidden="true" />Creating account…</>
                    ) : (
                      <>Create account <Icon name="arrow" className="su-btn__arrow" /></>
                    )}
                  </button>
                </div>

                <p className="su-legal">
                  By creating an account you agree to KashCare&apos;s terms and privacy practices, which will be published before use with real client information.
                </p>
                <p className="kc-credit">A Kashsam Data Solutions product</p>
              </form>
            )}

            {step === "done" && (
              <div className="su-panel su-done" role="status">
                <div className="su-done__icon"><Icon name="mail" className="su-icon" /></div>
                <h1 ref={headingRef} tabIndex={-1}>Check your inbox</h1>
                <p className="su-card__sub">
                  If the address is eligible, a confirmation link will arrive by email.
                  Open it to finish setting up your workspace.
                </p>
                <div className="su-summary">
                  <div><span>Name</span><strong>{name.trim()}</strong></div>
                  <div><span>Email</span><strong>{email.trim()}</strong></div>
                  <div><span>Account</span><strong>{selected.label}</strong></div>
                </div>
                <div className="su-nav">
                  <button type="button" className="su-btn su-btn--ghost" onClick={() => setStep("details")}>
                    Edit details
                  </button>
                  <Link className="su-btn su-btn--primary" href="/login">
                    Go to sign in <Icon name="arrow" className="su-btn__arrow" />
                  </Link>
                </div>
              </div>
            )}

            {step !== "done" && (
              <p className="su-switch">
                Already have an account? <Link href="/login">Sign in</Link>
              </p>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
