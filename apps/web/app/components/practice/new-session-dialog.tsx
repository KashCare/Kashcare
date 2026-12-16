"use client";

import { useMemo, useState } from "react";
import { Dialog } from "../ui";
import { Button } from "../ui";
import { ActionForm } from "./action-dialog";
import { RadioRow, SelectField, TextField } from "./form-controls";
import { scheduleSessionAction } from "@/app/calendar/actions";
import { SESSION_MODE_LABELS, type ClientOption, type Clinician, type SessionMode } from "@/app/lib/practice-types";
import type { IconName } from "../home/icons";

export type NewSessionDefaults = {
  date: string;
  time?: string;
  clinicianId?: string;
  clientId?: string;
  mode?: SessionMode;
  waitlistId?: string;
};

/**
 * "New session": one client or a group, once or as a weekly / fortnightly
 * series. A clash on any date stops the whole booking and names the date.
 */
export default function NewSessionDialog({
  clinicians,
  clients,
  defaults,
  label = "New session",
  icon = "plus",
  variant = "primary",
  buttonSize = "md",
}: {
  clinicians: Clinician[];
  clients: ClientOption[];
  defaults: NewSessionDefaults;
  label?: string;
  icon?: IconName;
  variant?: "primary" | "secondary" | "ghost";
  buttonSize?: "sm" | "md";
}) {
  const [open, setOpen] = useState(false);
  const [round, setRound] = useState(0);
  if (clinicians.length === 0) return null;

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
      <Dialog open={open} onClose={() => setOpen(false)} title={defaults.waitlistId ? "Book from the waitlist" : "New session"} size="lg">
        {open && (
          <ActionForm
            key={round}
            action={scheduleSessionAction}
            hidden={defaults.waitlistId ? { waitlistId: defaults.waitlistId } : {}}
            submitLabel="Book"
            onDone={() => setOpen(false)}
            onCancel={() => setOpen(false)}
          >
            {(errors) => <Fields clinicians={clinicians} clients={clients} defaults={defaults} errors={errors} />}
          </ActionForm>
        )}
      </Dialog>
    </>
  );
}

function Fields({ clinicians, clients, defaults, errors }: { clinicians: Clinician[]; clients: ClientOption[]; defaults: NewSessionDefaults; errors: Record<string, string> }) {
  const [kind, setKind] = useState<"individual" | "group">("individual");
  const [repeat, setRepeat] = useState<"none" | "weekly" | "fortnightly">("none");
  const [clinicianId, setClinicianId] = useState(defaults.clinicianId ?? clinicians[0].id);
  const [filter, setFilter] = useState("");
  const fromWaitlist = Boolean(defaults.waitlistId);

  // The clinician's own clients first.
  const ordered = useMemo(
    () => [...clients].sort((a, b) => Number(b.clinicianId === clinicianId) - Number(a.clinicianId === clinicianId) || a.name.localeCompare(b.name)),
    [clients, clinicianId]
  );
  const shown = ordered.filter((c) => !filter || `${c.name} ${c.code}`.toLowerCase().includes(filter.toLowerCase()));

  return (
    <>
      {clinicians.length > 1 ? (
        <SelectField label="Clinician" name="clinicianId" value={clinicianId} onChange={(e) => setClinicianId(e.target.value)} error={errors.clinicianId}>
          {clinicians.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectField>
      ) : (
        <input type="hidden" name="clinicianId" value={clinicianId} />
      )}

      {!fromWaitlist && (
        <RadioRow
          legend="Session type"
          name="kind"
          value={kind}
          onChange={setKind}
          options={[
            { value: "individual", label: "One client" },
            { value: "group", label: "Group" },
          ]}
        />
      )}
      {fromWaitlist && <input type="hidden" name="kind" value="individual" />}

      {kind === "individual" ? (
        <SelectField label="Client" name="clientIds" defaultValue={defaults.clientId ?? ""} error={errors.clientIds} disabled={fromWaitlist}>
          <option value="" disabled>
            Choose a client
          </option>
          {ordered.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} · {c.code}
            </option>
          ))}
        </SelectField>
      ) : (
        <fieldset className="ka-fieldset ka-client-picker" aria-invalid={Boolean(errors.clientIds) || undefined}>
          <legend>Clients in the group</legend>
          <input type="search" className="ka-client-picker__filter" placeholder="Filter by name or code" aria-label="Filter clients" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <div className="ka-client-picker__list">
            {ordered.map((c) => (
              <label key={c.id} className="ka-check" hidden={!shown.includes(c)}>
                <input type="checkbox" name="clientIds" value={c.id} />
                <span>
                  {c.name} <span className="ka-muted">· {c.code}</span>
                </span>
              </label>
            ))}
          </div>
          {errors.clientIds && <small className="ka-field__error">{errors.clientIds}</small>}
        </fieldset>
      )}
      {/* a disabled select isn't submitted */}
      {fromWaitlist && defaults.clientId && <input type="hidden" name="clientIds" value={defaults.clientId} />}

      <div className="ka-form-grid">
        <TextField label="Date" name="date" type="date" defaultValue={defaults.date} required error={errors.date} />
        <TextField label="Start time" name="time" type="time" step={300} defaultValue={defaults.time ?? "10:00"} required error={errors.time} />
        <TextField label="Length (minutes)" name="minutes" type="number" min={15} max={240} step={5} defaultValue={50} required error={errors.minutes} />
        <SelectField label="How" name="mode" defaultValue={defaults.mode ?? "in_person"} error={errors.mode}>
          {(Object.keys(SESSION_MODE_LABELS) as SessionMode[]).map((m) => (
            <option key={m} value={m}>
              {SESSION_MODE_LABELS[m]}
            </option>
          ))}
        </SelectField>
      </div>

      {!fromWaitlist && (
        <div className="ka-form-grid">
          <SelectField label="Repeat" name="repeat" value={repeat} onChange={(e) => setRepeat(e.target.value as typeof repeat)} error={errors.repeat}>
            <option value="none">Doesn&apos;t repeat</option>
            <option value="weekly">Every week</option>
            <option value="fortnightly">Every 2 weeks</option>
          </SelectField>
          {repeat !== "none" && (
            <TextField label="Number of sessions" name="count" type="number" min={2} max={26} defaultValue={6} required error={errors.count} hint="Up to 26." />
          )}
        </div>
      )}
      <p className="ka-muted ka-small">Times are India time. If any date clashes with another session, nothing is booked and we&apos;ll tell you which date.</p>
    </>
  );
}
