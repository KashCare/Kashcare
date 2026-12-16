"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { cancelBookingAction, requestBookingAction, type BookingFormState, type CancelFormState } from "@/app/book/actions";
import { fill, type BookingText } from "@/app/lib/i18n/booking";
import type { SessionMode } from "@/app/lib/practice-types";

/** The details form for a chosen slot. Every string comes from `t`. */
export function BookingForm({
  t,
  practice,
  practiceName,
  clinician,
  slot,
  slotLabel,
  modes,
  changeHref,
}: {
  t: BookingText;
  practice: string;
  practiceName: string;
  clinician: string;
  slot: string;
  slotLabel: string;
  modes: SessionMode[];
  changeHref: string;
}) {
  const [state, action, pending] = useActionState(requestBookingAction, { status: "idle" } as BookingFormState);
  const [forWhom, setForWhom] = useState<"self" | "child" | "other">("self");
  const errors = state.status === "error" ? (state.fieldErrors ?? {}) : {};
  const err = (key: string) => (errors[key] ? t.errors[errors[key] as keyof BookingText["errors"]] ?? t.errors.generic : undefined);

  if (state.status === "ok") {
    return (
      <section className="kb-card kb-done" aria-live="polite">
        <h2>{t.requestedTitle}</h2>
        <p>{fill(t.requestedBody, { practice: practiceName })}</p>
        <p className="kb-when">{slotLabel}</p>
        <div className="kb-ref">
          <span>{t.reference}</span>
          <strong>{state.reference}</strong>
          <small>{t.referenceHint}</small>
        </div>
        <Link className="kb-btn kb-btn--ghost" href={changeHref}>
          {t.bookAnother}
        </Link>
      </section>
    );
  }

  return (
    <form action={action} className="kb-card kb-form" noValidate id="details">
      <h2>{t.yourDetails}</h2>
      <p className="kb-when">
        <span>{t.selected}:</span> <strong>{slotLabel}</strong>{" "}
        <Link href={changeHref} className="kb-link">
          {t.change}
        </Link>
      </p>
      {state.status === "error" && (
        <p className="kb-error" role="alert">
          {t.errors[state.error as keyof BookingText["errors"]] ?? t.errors.generic}
        </p>
      )}
      <input type="hidden" name="practice" value={practice} />
      <input type="hidden" name="clinician" value={clinician} />
      <input type="hidden" name="slot" value={slot} />
      {/* Hidden from people; bots tend to fill it. */}
      <div className="kb-hp" aria-hidden="true">
        <label>
          Website <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      {modes.length > 1 ? (
        <fieldset className="kb-field">
          <legend>{t.howToMeet}</legend>
          <div className="kb-options">
            {modes.map((m, i) => (
              <label key={m}>
                <input type="radio" name="mode" value={m} defaultChecked={i === 0} />
                <span>{t.modes[m]}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : (
        <input type="hidden" name="mode" value={modes[0]} />
      )}

      <Field id="kb-name" label={t.name} error={err("name")}>
        <input id="kb-name" name="name" autoComplete="name" required maxLength={120} aria-invalid={Boolean(err("name")) || undefined} aria-describedby={err("name") ? "kb-name-error" : undefined} />
      </Field>
      <Field id="kb-phone" label={t.phone} hint={t.phoneHint} error={err("phone")}>
        <input
          id="kb-phone"
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          required
          maxLength={20}
          placeholder="+91"
          aria-invalid={Boolean(err("phone")) || undefined}
          aria-describedby={`kb-phone-hint${err("phone") ? " kb-phone-error" : ""}`}
        />
      </Field>
      <Field id="kb-email" label={`${t.email} (${t.optional})`} error={err("email")}>
        <input id="kb-email" name="email" type="email" autoComplete="email" maxLength={200} aria-invalid={Boolean(err("email")) || undefined} aria-describedby={err("email") ? "kb-email-error" : undefined} />
      </Field>
      <fieldset className="kb-field">
        <legend>{t.forWhom}</legend>
        <div className="kb-options">
          {(["self", "child", "other"] as const).map((value) => (
            <label key={value}>
              <input type="radio" name="forWhom" value={value} checked={forWhom === value} onChange={() => setForWhom(value)} />
              <span>{t.forWhomOptions[value]}</span>
            </label>
          ))}
        </div>
        {forWhom === "child" && <p className="kb-hint">{t.childNote}</p>}
      </fieldset>
      <p className="kb-hint">{t.privacyNote}</p>
      <label className="kb-agree">
        <input type="checkbox" name="agree" required aria-invalid={Boolean(err("agree")) || undefined} aria-describedby={err("agree") ? "kb-agree-error" : undefined} />
        <span>
          {fill(t.agree, { practice: practiceName })}{" "}
          <a href={`/book/${practice}/privacy`} target="_blank" rel="noreferrer">
            {fill(t.privacyAgreeLink, { practice: practiceName })}
          </a>
          .
        </span>
      </label>
      {err("agree") && (
        <small className="kb-field__error" id="kb-agree-error">
          {err("agree")}
        </small>
      )}
      <button type="submit" className="kb-btn" disabled={pending}>
        {pending ? t.submitting : t.submit}
      </button>
    </form>
  );
}

function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="kb-field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && (
        <small className="kb-hint" id={`${id}-hint`}>
          {hint}
        </small>
      )}
      {error && (
        <small className="kb-field__error" id={`${id}-error`}>
          {error}
        </small>
      )}
    </div>
  );
}

export function CancelForm({ t }: { t: BookingText }) {
  const [state, action, pending] = useActionState(cancelBookingAction, { status: "idle" } as CancelFormState);
  if (state.status === "ok") {
    return (
      <p className="kb-card kb-done" role="status">
        {t.cancelled}
      </p>
    );
  }
  return (
    <form action={action} className="kb-card kb-form">
      <p>{t.cancelIntro}</p>
      {state.status === "not_found" && (
        <p className="kb-error" role="alert">
          {t.cancelNotFound}
        </p>
      )}
      {state.status === "error" && (
        <p className="kb-error" role="alert">
          {t.errors.generic}
        </p>
      )}
      <div className="kb-field">
        <label htmlFor="kb-ref">{t.referenceLabel}</label>
        <input id="kb-ref" name="reference" required placeholder="BK-XXXXXX" autoCapitalize="characters" maxLength={12} />
      </div>
      <div className="kb-field">
        <label htmlFor="kb-cancel-phone">{t.phone}</label>
        <input id="kb-cancel-phone" name="phone" type="tel" inputMode="tel" required maxLength={20} />
      </div>
      <button type="submit" className="kb-btn kb-btn--danger" disabled={pending}>
        {t.cancelSubmit}
      </button>
    </form>
  );
}
