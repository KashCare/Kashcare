"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Button, Dialog, toast } from "../ui";
import {
  applyErasureAction,
  closeDataRequestAction,
  completeErasureAction,
  logDataRequestAction,
  savePrivacySettingsAction,
} from "@/app/data-requests/actions";
import type { FormState } from "@/app/clients/actions";
import { formatDate } from "@/app/lib/format";
import {
  DATA_REQUEST_KIND_LABELS,
  DATA_REQUEST_VIA_LABELS,
  REQUESTER_RELATION_LABELS,
  type ClientOption,
  type DataRequest,
  type DataRequestKind,
  type PrivacySettings,
  type RetentionHold,
} from "@/app/lib/practice-types";
import { ActionDialog } from "./action-dialog";
import { FormMessage, SelectField, TextAreaField, TextField } from "./form-controls";

const KIND_HINTS: Record<DataRequestKind, string> = {
  access: "They want a summary or copy of the personal data the practice holds.",
  correction: "Something is wrong or incomplete, for example a phone number or date of birth.",
  erasure: "They want their data erased. Contact details go straight away; clinical records are kept until the retention period ends.",
  grievance: "A complaint about how their data was handled. It doesn't have to be about a client.",
};

export function LogRequestDialog({
  clients,
  today,
  client,
  label = "Log a request",
  variant = "primary",
}: {
  clients: ClientOption[];
  today: string;
  client?: { id: string; name: string };
  label?: string;
  variant?: "primary" | "secondary" | "ghost";
}) {
  return (
    <ActionDialog
      label={label}
      title="Log a data request"
      description="Record what the person asked for. Don't write clinical details here."
      action={logDataRequestAction}
      hidden={client ? { clientId: client.id } : {}}
      submitLabel="Log request"
      icon="plus"
      variant={variant}
      size="lg"
    >
      {(errors) => <RequestFields errors={errors} clients={clients} today={today} client={client} />}
    </ActionDialog>
  );
}

function RequestFields({ errors, clients, today, client }: { errors: Record<string, string>; clients: ClientOption[]; today: string; client?: { id: string; name: string } }) {
  const [kind, setKind] = useState<DataRequestKind>("access");
  return (
    <>
      <fieldset className="ka-fieldset">
        <legend>What did they ask for?</legend>
        <div className="ka-role-options">
          {(Object.keys(DATA_REQUEST_KIND_LABELS) as DataRequestKind[]).map((k) => (
            <label key={k} className="ka-role-option">
              <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} />
              <span>
                <strong>{DATA_REQUEST_KIND_LABELS[k]}</strong>
                <small>{KIND_HINTS[k]}</small>
              </span>
            </label>
          ))}
        </div>
        {errors.kind && <small className="ka-field__error">{errors.kind}</small>}
      </fieldset>
      {client ? (
        <p className="ka-muted ka-small">About {client.name}</p>
      ) : (
        <SelectField label="Client" name="clientId" defaultValue="" error={errors.clientId} optional={kind === "grievance"}>
          <option value="">{kind === "grievance" ? "Not about a particular client" : "Choose a client"}</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.code})
            </option>
          ))}
        </SelectField>
      )}
      <div className="ka-form-grid">
        <TextField label="Who asked" name="requesterName" error={errors.requesterName} required maxLength={120} />
        <SelectField label="They are" name="requesterRelation" defaultValue="self">
          {Object.entries(REQUESTER_RELATION_LABELS).map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </SelectField>
        <SelectField label="How it arrived" name="receivedVia" defaultValue="" error={errors.receivedVia}>
          <option value="" disabled>
            Choose one
          </option>
          {Object.entries(DATA_REQUEST_VIA_LABELS).map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </SelectField>
        <TextField label="Date received" name="receivedOn" type="date" max={today} defaultValue={today} error={errors.receivedOn} required />
      </div>
      <TextField label="How to reply" name="contact" optional maxLength={200} error={errors.contact} hint="A phone number or email for the reply, if different from the client record." />
      <TextAreaField label="What they asked" name="summary" error={errors.summary} required maxLength={1000} hint="In plain words, for example “Wants a copy of their records” or “Phone number on file is wrong”." />
    </>
  );
}

export function CloseRequestDialog({ request }: { request: DataRequest }) {
  const [status, setStatus] = useState<"completed" | "declined">("completed");
  const erasure = request.kind === "erasure";
  return (
    <ActionDialog
      label={erasure ? "Decline" : "Close"}
      title={`${erasure ? "Decline" : "Close"} request ${request.reference}`}
      description={erasure ? "If the record has to be kept (for example a legal hold), explain why. The reason is kept with the request." : "Say what was done. The outcome is kept with the request."}
      action={closeDataRequestAction}
      hidden={{ requestId: request.id, clientId: request.clientId ?? "", ...(erasure ? { status: "declined" } : {}) }}
      submitLabel={erasure || status === "declined" ? "Decline request" : "Mark as done"}
      variant="ghost"
    >
      {(errors) => (
        <>
          {!erasure && (
            <fieldset className="ka-fieldset">
              <legend>Outcome</legend>
              <div className="ka-role-options">
                <label className="ka-role-option">
                  <input type="radio" name="status" value="completed" checked={status === "completed"} onChange={() => setStatus("completed")} />
                  <span>
                    <strong>Done</strong>
                    <small>{request.kind === "access" ? "The export was shared with them." : request.kind === "correction" ? "The record was corrected." : "The grievance was answered."}</small>
                  </span>
                </label>
                <label className="ka-role-option">
                  <input type="radio" name="status" value="declined" checked={status === "declined"} onChange={() => setStatus("declined")} />
                  <span>
                    <strong>Declined</strong>
                    <small>Say why, for example the person couldn&apos;t be verified.</small>
                  </span>
                </label>
              </div>
            </fieldset>
          )}
          <TextAreaField label={erasure ? "Why it's declined" : "What was done"} name="outcome" error={errors.outcome} required maxLength={1000} />
        </>
      )}
    </ActionDialog>
  );
}

export function ApplyErasureDialog({ request, retentionYears }: { request: DataRequest; retentionYears: number }) {
  return (
    <ActionDialog
      label="Apply erasure"
      title={`Apply erasure request ${request.reference}`}
      description={
        <>
          For {request.clientName ?? "this client"} ({request.clientCode}). Their phone, email, emergency contact and referral source are removed now, and their record becomes read-only.
          Clinical records are kept for {retentionYears} {retentionYears === 1 ? "year" : "years"} after their last contact, then can be erased. This can&apos;t be undone.
        </>
      }
      action={applyErasureAction}
      hidden={{ requestId: request.id, clientId: request.clientId ?? "" }}
      submitLabel="Apply erasure"
      variant="secondary"
      danger
    >
      {(errors) => (
        <div>
          <label className="ka-check">
            <input type="checkbox" name="confirmed" aria-invalid={Boolean(errors.confirmed) || undefined} />
            <span>I&apos;ve checked who made the request, and the client&apos;s episodes are closed with no sessions booked.</span>
          </label>
          {errors.confirmed && <small className="ka-field__error">{errors.confirmed}</small>}
        </div>
      )}
    </ActionDialog>
  );
}

export function CompleteErasureDialog({ hold }: { hold: RetentionHold }) {
  return (
    <ActionDialog
      label="Complete erasure"
      title={`Complete erasure for ${hold.clientCode}`}
      description={`The retention period ended on ${formatDate(hold.retainUntil)}. The client's name, date of birth and other identity details are removed and the record is deleted. This can't be undone.`}
      action={completeErasureAction}
      hidden={{ clientId: hold.clientId }}
      submitLabel="Complete erasure"
      variant="secondary"
      danger
    >
      {(errors) => <TextAreaField label="Reason" name="reason" error={errors.reason} required maxLength={500} defaultValue="Retention period ended" />}
    </ActionDialog>
  );
}

/** Downloads a client's data as JSON. Uses fetch so errors show here, not as a new page. */
export function ExportDataDialog({ clientId, clinical }: { clientId: string; clinical: boolean }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/clients/${clientId}/export`, { method: "POST", body: new FormData(event.currentTarget) });
      if (!response.ok) {
        setError((await response.text()) || "We couldn't export the data.");
        return;
      }
      const blob = await response.blob();
      const name = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "")?.[1] ?? "kashcare-export.json";
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      URL.revokeObjectURL(url);
      toast("Export downloaded. Share it with the client securely.");
      setOpen(false);
    } catch {
      setError("We couldn't export the data. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button size="sm" icon="download" onClick={() => { setError(null); setOpen(true); }}>
        Export data
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Export this client's data"
        description={
          clinical
            ? "A JSON file with their details, consents, sessions, invoices and the clinical records you can read (signed notes, plans and assessments)."
            : "A JSON file with their details, consents, sessions and invoices. Clinical records are only included when their clinician exports."
        }
      >
        <form onSubmit={submit} className="ka-stack" noValidate>
          {error && <FormMessage status="error" message={error} />}
          <TextField label="Reason" name="reason" required maxLength={500} hint="For example the request reference (DR-0004). Kept in the audit trail." />
          <div className="ka-button-row ka-form-actions">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={pending} icon="download">
              Download
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

export function PrivacySettingsForm({ settings }: { settings: PrivacySettings }) {
  const [state, formAction, pending] = useActionState(savePrivacySettingsAction, { status: "idle" } as FormState);
  const handled = useRef<FormState | null>(null);
  useEffect(() => {
    if (state.status === "ok" && handled.current !== state) {
      handled.current = state;
      toast(state.message ?? "Saved.");
    }
  }, [state]);
  const errors = state.fieldErrors ?? {};
  return (
    <form action={formAction} className="ka-stack" noValidate>
      <FormMessage status={state.status} message={state.status === "error" ? state.message : undefined} />
      <fieldset className="ka-fieldset">
        <legend>Grievance officer</legend>
        <p className="ka-muted ka-small">Shown on your privacy notice and booking pages, so clients know who to contact about their data.</p>
        <div className="ka-form-grid">
          <TextField label="Name" name="officer" defaultValue={settings.officer ?? ""} error={errors.officer} maxLength={120} />
          <TextField label="Email" name="email" type="email" defaultValue={settings.email ?? ""} error={errors.email} optional />
          <TextField label="Phone" name="phone" type="tel" inputMode="tel" defaultValue={settings.phone ?? ""} error={errors.phone} optional />
        </div>
      </fieldset>
      <TextField
        label="Keep records for (years after last contact)"
        name="retentionYears"
        type="number"
        min={1}
        max={30}
        defaultValue={settings.retentionYears}
        error={errors.retentionYears}
        hint="After an erasure request, clinical records are kept this long, then erased. Confirm the right period with your legal adviser."
      />
      <div className="ka-button-row">
        <Button type="submit" variant="primary" loading={pending}>
          Save privacy settings
        </Button>
      </div>
    </form>
  );
}
