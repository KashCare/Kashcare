"use client";

import { useId, useRef, useState, useTransition } from "react";
import {
  LANGUAGES,
  PRACTICE_TYPES,
  SESSION_LENGTHS,
  fieldErrors,
  practiceDetailsSchema,
  practiceSettingsSchema,
  type FieldErrors,
} from "@/app/lib/validation/practice";
import { createPractice } from "./actions";

type Draft = {
  type: "solo" | "clinic" | "campus";
  name: string;
  fullName: string;
  city: string;
  languages: string[];
  sessionMinutes: string;
  feeRupees: string;
  seesClients: boolean;
};

const STEPS = ["Your practice", "How you work"] as const;

/**
 * Two-step practice setup. Each step validates inline before moving on; the
 * server action validates everything again and creates the practice.
 */
export default function PracticeSetupForm() {
  const id = useId();
  const [step, setStep] = useState<0 | 1>(0);
  const [draft, setDraft] = useState<Draft>({
    type: "solo",
    name: "",
    fullName: "",
    city: "",
    languages: ["en"],
    sessionMinutes: "50",
    feeRupees: "",
    seesClients: true,
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const headingRef = useRef<HTMLHeadingElement>(null);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const focusFirstError = (found: FieldErrors) => {
    const first = Object.keys(found).find((key) => found[key]);
    if (first) document.getElementById(`${id}-${first}`)?.focus();
  };

  const settings = () => ({
    languages: draft.languages,
    sessionMinutes: draft.sessionMinutes,
    feeRupees: draft.feeRupees === "" ? "0" : draft.feeRupees,
    seesClients: draft.type === "solo" ? true : draft.seesClients,
  });

  function next(event: React.FormEvent) {
    event.preventDefault();
    const result = practiceDetailsSchema.safeParse(draft);
    if (!result.success) {
      const found = fieldErrors(result.error);
      setErrors(found);
      focusFirstError(found);
      return;
    }
    setErrors({});
    setStep(1);
    requestAnimationFrame(() => headingRef.current?.focus());
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    const result = practiceSettingsSchema.safeParse(settings());
    if (!result.success) {
      const found = fieldErrors(result.error);
      setErrors(found);
      focusFirstError(found);
      return;
    }
    setMessage("");
    startTransition(async () => {
      const response = await createPractice({ ...practiceDetailsSchema.parse(draft), ...result.data });
      // On success the action redirects; we only get here on failure.
      if (response && !response.ok) {
        setMessage(response.message ?? "We couldn't create your practice.");
        if (response.fieldErrors) {
          setErrors(response.fieldErrors);
          if (["type", "name", "fullName", "city"].some((key) => response.fieldErrors?.[key])) setStep(0);
        }
      }
    });
  }

  const describe = (key: string, hint?: boolean) =>
    [hint ? `${id}-${key}-hint` : null, errors[key] ? `${id}-${key}-error` : null].filter(Boolean).join(" ") || undefined;

  const error = (key: string) =>
    errors[key] ? (
      <p className="auth-field-error" id={`${id}-${key}-error`}>
        {errors[key]}
      </p>
    ) : null;

  return (
    <div className="auth-card">
      <div className="auth-card-header">
        <div>
          <p className="auth-steps" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
            {STEPS.map((label, index) => (
              <span key={label} className={index === step ? "is-current" : index < step ? "is-done" : undefined}>
                {index + 1}. {label}
              </span>
            ))}
          </p>
          <h2 ref={headingRef} tabIndex={-1}>
            {step === 0 ? "Set up your practice" : "How you work"}
          </h2>
          <p>
            {step === 0
              ? "Tell us about your practice. You can change these details later in settings."
              : "These become the defaults for new sessions and invoices."}
          </p>
        </div>
      </div>

      {step === 0 ? (
        <form onSubmit={next} className="auth-form" noValidate>
          <fieldset className="auth-choices" aria-describedby={describe("type")}>
            <legend>Kind of practice</legend>
            {PRACTICE_TYPES.map((option) => (
              <label key={option.value} className="auth-choice">
                <input
                  type="radio"
                  name="type"
                  value={option.value}
                  checked={draft.type === option.value}
                  onChange={() => set("type", option.value)}
                  id={option.value === draft.type ? `${id}-type` : undefined}
                />
                <span>
                  <strong>{option.label}</strong>
                  <small>{option.hint}</small>
                </span>
              </label>
            ))}
            {error("type")}
          </fieldset>

          <div className="auth-field">
            <label htmlFor={`${id}-name`}>{draft.type === "campus" ? "Institution or centre name" : "Practice name"}</label>
            <input
              id={`${id}-name`}
              value={draft.name}
              onChange={(e) => set("name", e.target.value)}
              autoComplete="organization"
              aria-invalid={Boolean(errors.name) || undefined}
              aria-describedby={describe("name")}
              required
            />
            {error("name")}
          </div>

          <div className="auth-field">
            <label htmlFor={`${id}-fullName`}>Your name</label>
            <input
              id={`${id}-fullName`}
              value={draft.fullName}
              onChange={(e) => set("fullName", e.target.value)}
              autoComplete="name"
              aria-invalid={Boolean(errors.fullName) || undefined}
              aria-describedby={describe("fullName")}
              required
            />
            {error("fullName")}
          </div>

          <div className="auth-field">
            <label htmlFor={`${id}-city`}>
              City <span className="auth-optional">(optional)</span>
            </label>
            <input
              id={`${id}-city`}
              value={draft.city}
              onChange={(e) => set("city", e.target.value)}
              autoComplete="address-level2"
              aria-invalid={Boolean(errors.city) || undefined}
              aria-describedby={describe("city")}
            />
            {error("city")}
          </div>

          <button type="submit" className="auth-button">
            Continue
          </button>
        </form>
      ) : (
        <form onSubmit={submit} className="auth-form" noValidate>
          <fieldset className="auth-checks" aria-describedby={describe("languages", true)}>
            <legend>Languages you offer sessions in</legend>
            <p className="auth-hint" id={`${id}-languages-hint`}>
              Clients will be able to filter by these when booking.
            </p>
            <div className="auth-checks__grid">
              {LANGUAGES.map((language, index) => (
                <label key={language.code}>
                  <input
                    type="checkbox"
                    id={index === 0 ? `${id}-languages` : undefined}
                    checked={draft.languages.includes(language.code)}
                    onChange={(e) =>
                      set(
                        "languages",
                        e.target.checked
                          ? [...draft.languages, language.code]
                          : draft.languages.filter((code) => code !== language.code)
                      )
                    }
                  />
                  {language.label}
                </label>
              ))}
            </div>
            {error("languages")}
          </fieldset>

          <div className="auth-field">
            <label htmlFor={`${id}-sessionMinutes`}>Usual session length</label>
            <select
              id={`${id}-sessionMinutes`}
              value={draft.sessionMinutes}
              onChange={(e) => set("sessionMinutes", e.target.value)}
              aria-invalid={Boolean(errors.sessionMinutes) || undefined}
              aria-describedby={describe("sessionMinutes")}
            >
              {SESSION_LENGTHS.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {minutes} minutes
                </option>
              ))}
            </select>
            {error("sessionMinutes")}
          </div>

          <div className="auth-field">
            <label htmlFor={`${id}-feeRupees`}>
              Default session fee (₹) <span className="auth-optional">(optional)</span>
            </label>
            <input
              id={`${id}-feeRupees`}
              inputMode="decimal"
              value={draft.feeRupees}
              onChange={(e) => set("feeRupees", e.target.value)}
              placeholder="e.g. 1500"
              aria-invalid={Boolean(errors.feeRupees) || undefined}
              aria-describedby={describe("feeRupees")}
            />
            {error("feeRupees")}
          </div>

          {draft.type !== "solo" && (
            <label className="auth-toggle">
              <input type="checkbox" checked={draft.seesClients} onChange={(e) => set("seesClients", e.target.checked)} />
              <span>
                <strong>I also see clients myself</strong>
                <small>Gives you a clinician role. Without it you manage the practice but can&apos;t open clinical records.</small>
              </span>
            </label>
          )}

          <div className="auth-actions">
            <button type="button" className="auth-button auth-button--secondary" onClick={() => setStep(0)} disabled={pending}>
              Back
            </button>
            <button type="submit" className="auth-button" disabled={pending} aria-busy={pending || undefined}>
              {pending ? "Creating your practice…" : "Create practice"}
            </button>
          </div>

          {message && (
            <p role="alert" className="auth-message auth-message-error">
              {message}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
