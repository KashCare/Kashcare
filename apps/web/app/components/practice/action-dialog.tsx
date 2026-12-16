"use client";

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Dialog, toast } from "../ui";
import type { IconName } from "../home/icons";
import type { FormState } from "@/app/clients/actions";
import { FormMessage } from "./form-controls";

type Action = (previous: FormState, formData: FormData) => Promise<FormState>;

/**
 * A button that opens a dialog holding one server-action form. Hidden fields
 * carry the record ids; `children` renders the inputs and receives the
 * current field errors. On success the dialog closes and a toast confirms.
 */
export function ActionDialog({
  label,
  title,
  description,
  action,
  hidden,
  submitLabel,
  icon,
  variant = "secondary",
  danger = false,
  size = "md",
  buttonSize = "sm",
  children,
}: {
  label: string;
  title: string;
  description?: ReactNode;
  action: Action;
  hidden: Record<string, string>;
  submitLabel: string;
  icon?: IconName;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  danger?: boolean;
  size?: "md" | "lg";
  buttonSize?: "sm" | "md";
  children: (fieldErrors: Record<string, string>) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // A fresh key per opening resets the form and its last result.
  const [round, setRound] = useState(0);

  return (
    <>
      <Button
        variant={variant}
        size={buttonSize}
        icon={icon}
        onClick={() => {
          setRound((value) => value + 1);
          setOpen(true);
        }}
      >
        {label}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={title} description={description} size={size}>
        {open && (
          <ActionForm key={round} action={action} hidden={hidden} submitLabel={submitLabel} danger={danger} onDone={() => setOpen(false)} onCancel={() => setOpen(false)}>
            {children}
          </ActionForm>
        )}
      </Dialog>
    </>
  );
}

export function ActionForm({
  action,
  hidden,
  submitLabel,
  danger,
  onDone,
  onCancel,
  children,
}: {
  action: Action;
  hidden: Record<string, string>;
  submitLabel: string;
  danger?: boolean;
  onDone?: () => void;
  onCancel?: () => void;
  children: (fieldErrors: Record<string, string>) => ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, { status: "idle" } as FormState);
  const handled = useRef<FormState | null>(null);

  useEffect(() => {
    if (state.status === "ok" && handled.current !== state) {
      handled.current = state;
      if (state.message) toast(state.message);
      onDone?.();
    }
  }, [state, onDone]);

  return (
    <form action={formAction} className="ka-stack" noValidate>
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {state.status === "error" && <FormMessage status="error" message={state.message} />}
      {children(state.fieldErrors ?? {})}
      <div className="ka-button-row ka-form-actions">
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
            Cancel
          </Button>
        )}
        <Button type="submit" variant={danger ? "danger" : "primary"} loading={pending}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
