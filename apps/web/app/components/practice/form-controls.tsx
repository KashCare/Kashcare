"use client";

import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

/**
 * Labelled form controls with inline errors wired up for screen readers
 * (aria-invalid + aria-describedby). Styles: .ka-field in app/ui.css.
 */

type Common = { label: ReactNode; error?: string; hint?: ReactNode; optional?: boolean; className?: string };

function useDescribedBy(error?: string, hint?: ReactNode) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return { id, hintId, errorId, describedBy: [hintId, errorId].filter(Boolean).join(" ") || undefined };
}

function Label({ htmlFor, label, optional }: { htmlFor: string; label: ReactNode; optional?: boolean }) {
  return (
    <label htmlFor={htmlFor} className="ka-field__label">
      {label}
      {optional && <span className="ka-field__optional"> (optional)</span>}
    </label>
  );
}

function Messages({ hint, hintId, error, errorId }: { hint?: ReactNode; hintId?: string; error?: string; errorId?: string }) {
  return (
    <>
      {hint && (
        <small className="ka-field__hint" id={hintId}>
          {hint}
        </small>
      )}
      {error && (
        <small className="ka-field__error" id={errorId}>
          {error}
        </small>
      )}
    </>
  );
}

export function TextField({ label, error, hint, optional, className, ...input }: Common & InputHTMLAttributes<HTMLInputElement>) {
  const ids = useDescribedBy(error, hint);
  const id = input.id ?? ids.id;
  return (
    <div className={`ka-field${className ? ` ${className}` : ""}`}>
      <Label htmlFor={id} label={label} optional={optional} />
      <input {...input} id={id} aria-invalid={Boolean(error) || undefined} aria-describedby={ids.describedBy} />
      <Messages hint={hint} hintId={ids.hintId} error={error} errorId={ids.errorId} />
    </div>
  );
}

export function SelectField({
  label,
  error,
  hint,
  optional,
  className,
  children,
  ...select
}: Common & SelectHTMLAttributes<HTMLSelectElement> & { children: ReactNode }) {
  const ids = useDescribedBy(error, hint);
  const id = select.id ?? ids.id;
  return (
    <div className={`ka-field${className ? ` ${className}` : ""}`}>
      <Label htmlFor={id} label={label} optional={optional} />
      <select {...select} id={id} aria-invalid={Boolean(error) || undefined} aria-describedby={ids.describedBy}>
        {children}
      </select>
      <Messages hint={hint} hintId={ids.hintId} error={error} errorId={ids.errorId} />
    </div>
  );
}

export function TextAreaField({ label, error, hint, optional, className, ...textarea }: Common & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ids = useDescribedBy(error, hint);
  const id = textarea.id ?? ids.id;
  return (
    <div className={`ka-field${className ? ` ${className}` : ""}`}>
      <Label htmlFor={id} label={label} optional={optional} />
      <textarea rows={3} {...textarea} id={id} aria-invalid={Boolean(error) || undefined} aria-describedby={ids.describedBy} />
      <Messages hint={hint} hintId={ids.hintId} error={error} errorId={ids.errorId} />
    </div>
  );
}

/** A group of radio options shown as a compact segmented row. */
export function RadioRow<T extends string>({
  legend,
  name,
  options,
  value,
  onChange,
  disabled,
}: {
  legend: ReactNode;
  name: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="ka-radio-row" disabled={disabled}>
      <legend>{legend}</legend>
      <div>
        {options.map((option) => (
          <label key={option.value} className={option.value === value ? "is-checked" : undefined}>
            <input type="radio" name={name} value={option.value} checked={option.value === value} onChange={() => onChange(option.value)} />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Form-level message: an error (role=alert) or a success note. */
export function FormMessage({ status, message }: { status?: "idle" | "error" | "ok"; message?: string }) {
  if (!message || status === "idle") return null;
  return status === "error" ? (
    <p className="ka-inline-error" role="alert">
      {message}
    </p>
  ) : (
    <p className="ka-form-success" role="status">
      {message}
    </p>
  );
}
