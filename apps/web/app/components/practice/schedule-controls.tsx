"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Button, toast } from "../ui";
import { ActionDialog, ActionForm } from "./action-dialog";
import { FormMessage, SelectField, TextAreaField, TextField } from "./form-controls";
import {
  addTimeOffAction,
  addWaitlistAction,
  confirmRequestAction,
  declineRequestAction,
  removeTimeOffAction,
  saveAvailabilityAction,
  saveBookingPageAction,
  updateWaitlistAction,
} from "@/app/calendar/actions";
import type { FormState } from "@/app/clients/actions";
import {
  SESSION_MODE_LABELS,
  TIME_OF_DAY_LABELS,
  WEEKDAY_LABELS,
  type AvailabilityRule,
  type BookingPageSettings,
  type BookingRequest,
  type ClientOption,
  type Clinician,
  type SessionMode,
  type WaitlistEntry,
} from "@/app/lib/practice-types";
import { formatDateTime } from "@/app/lib/format";

const MODES = Object.keys(SESSION_MODE_LABELS) as SessionMode[];
const digits = (value: string | null) => (value ?? "").replace(/\D/g, "").slice(-10);

// ---------------------------------------------------------------------------
// Booking requests
// ---------------------------------------------------------------------------
export function ConfirmRequestDialog({ request, clients }: { request: BookingRequest; clients: ClientOption[] }) {
  const match = clients.find((c) => c.phone && digits(c.phone) === digits(request.phone));
  return (
    <ActionDialog
      label="Confirm"
      title={`Confirm ${request.name}'s request`}
      description={`${formatDateTime(request.startsAt)} with ${request.clinicianName ?? "the clinician"} · ${SESSION_MODE_LABELS[request.mode]}`}
      action={confirmRequestAction}
      hidden={{ requestId: request.id }}
      submitLabel="Confirm and book"
      variant="primary"
    >
      {(errors) => (
        <>
          <SelectField
            label="Client record"
            name="clientId"
            defaultValue={match?.id ?? "new"}
            error={errors.clientId}
            hint={match ? "We found a client with the same mobile number." : "Registers a new client from the name and contact details given."}
          >
            <option value="new">Register as a new client</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {c.code}
              </option>
            ))}
          </SelectField>
          {request.forWhom === "child" && (
            <p className="ka-inline-warning">This is for a child. Add the guardian and record their consent at the first session.</p>
          )}
          <p className="ka-muted ka-small">Let {request.name} know it&apos;s confirmed (by phone or email). Automatic messages come in a later step.</p>
        </>
      )}
    </ActionDialog>
  );
}

export function DeclineRequestDialog({ request }: { request: BookingRequest }) {
  return (
    <ActionDialog
      label="Decline"
      title={`Decline ${request.name}'s request?`}
      description="The time becomes free again on the booking page."
      action={declineRequestAction}
      hidden={{ requestId: request.id }}
      submitLabel="Decline request"
      variant="ghost"
      danger
    >
      {(errors) => <TextAreaField label="Reason" name="reason" required maxLength={500} error={errors.reason} hint="Kept in the audit trail. Let the person know yourself." />}
    </ActionDialog>
  );
}

// ---------------------------------------------------------------------------
// Waitlist
// ---------------------------------------------------------------------------
export function AddWaitlistDialog({ clients, clinicians }: { clients: ClientOption[]; clinicians: Clinician[] }) {
  return (
    <ActionDialog label="Add to waitlist" icon="plus" title="Add a client to the waitlist" action={addWaitlistAction} hidden={{}} submitLabel="Add" variant="primary" buttonSize="md">
      {(errors) => (
        <>
          <SelectField label="Client" name="clientId" defaultValue="" error={errors.clientId}>
            <option value="" disabled>
              Choose a client
            </option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {c.code}
              </option>
            ))}
          </SelectField>
          <SelectField label="Clinician" name="clinicianId" defaultValue="" optional>
            <option value="">Anyone</option>
            {clinicians.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
          <fieldset className="ka-fieldset">
            <legend>Preferred days</legend>
            <div className="ka-day-checks">
              {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                <label key={d} className="ka-check">
                  <input type="checkbox" name="preferredDays" value={d} />
                  <span>{WEEKDAY_LABELS[d].slice(0, 3)}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="ka-form-grid">
            <SelectField label="Preferred times" name="preferredTimes" defaultValue="any">
              {Object.entries(TIME_OF_DAY_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
            <SelectField label="How" name="mode" defaultValue="" optional>
              <option value="">Any</option>
              {MODES.map((m) => (
                <option key={m} value={m}>
                  {SESSION_MODE_LABELS[m]}
                </option>
              ))}
            </SelectField>
          </div>
          <TextField label="Scheduling note" name="note" optional maxLength={200} error={errors.note} hint="Only about timing, for example “after 4 pm on weekdays”. No clinical details." />
        </>
      )}
    </ActionDialog>
  );
}

export function WaitlistStatusButton({ entry }: { entry: WaitlistEntry }) {
  const next = entry.status === "offered" ? "waiting" : "offered";
  return (
    <span className="ka-inline-form">
      <ActionForm action={updateWaitlistAction} hidden={{ entryId: entry.id, status: next }} submitLabel={next === "offered" ? "Mark offered" : "Back to waiting"}>
        {() => null}
      </ActionForm>
    </span>
  );
}

export function RemoveWaitlistDialog({ entry }: { entry: WaitlistEntry }) {
  return (
    <ActionDialog
      label="Remove"
      title={`Remove ${entry.clientName} from the waitlist?`}
      action={updateWaitlistAction}
      hidden={{ entryId: entry.id, status: "removed" }}
      submitLabel="Remove"
      variant="ghost"
      danger
    >
      {(errors) => <TextField label="Reason" name="reason" required maxLength={500} error={errors.reason} placeholder="For example: found a slot elsewhere" />}
    </ActionDialog>
  );
}

// ---------------------------------------------------------------------------
// Working hours
// ---------------------------------------------------------------------------
type Row = AvailabilityRule & { key: number };

export function WeeklyHoursEditor({ clinicianId, rules }: { clinicianId: string; rules: AvailabilityRule[] }) {
  const counter = useRef(rules.length);
  const [rows, setRows] = useState<Row[]>(() => rules.map((r, i) => ({ ...r, key: i })));
  const [state, formAction, pending] = useActionState(saveAvailabilityAction, { status: "idle" } as FormState);
  const handled = useRef<FormState | null>(null);
  useEffect(() => {
    if (state.status === "ok" && handled.current !== state) {
      handled.current = state;
      toast(state.message ?? "Saved.");
    }
  }, [state]);

  const update = (key: number, patch: Partial<AvailabilityRule>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const add = (weekday: number) => {
    const last = rows.filter((r) => r.weekday === weekday).at(-1);
    counter.current += 1;
    setRows((all) => [...all, { key: counter.current, weekday, start: last ? last.end : "09:00", end: last ? "20:00" : "17:00", modes: ["in_person", "video"] }]);
  };
  const copyMonday = () => {
    const monday = rows.filter((r) => r.weekday === 1);
    const copies = [2, 3, 4, 5].flatMap((weekday) =>
      monday.map((r) => {
        counter.current += 1;
        return { ...r, weekday, key: counter.current };
      })
    );
    setRows((all) => [...all.filter((r) => r.weekday === 1 || r.weekday > 5), ...copies]);
  };
  const payload = JSON.stringify(rows.map(({ weekday, start, end, modes }) => ({ weekday, start, end, modes })));

  return (
    <form action={formAction} className="ka-stack">
      <input type="hidden" name="clinicianId" value={clinicianId} />
      <input type="hidden" name="rules" value={payload} />
      <FormMessage status={state.status} message={state.status === "error" ? state.message : undefined} />
      <ul className="ka-hours">
        {[1, 2, 3, 4, 5, 6, 7].map((weekday) => {
          const blocks = rows.filter((r) => r.weekday === weekday);
          return (
            <li key={weekday} className="ka-hours__day">
              <strong className="ka-hours__name">{WEEKDAY_LABELS[weekday]}</strong>
              <div className="ka-hours__blocks">
                {blocks.length === 0 && <span className="ka-muted ka-small">Not available</span>}
                {blocks.map((r) => (
                  <div key={r.key} className="ka-hours__block" role="group" aria-label={`${WEEKDAY_LABELS[weekday]} block`}>
                    <input type="time" step={900} value={r.start} aria-label="From" onChange={(e) => update(r.key, { start: e.target.value })} />
                    <span aria-hidden="true">–</span>
                    <input type="time" step={900} value={r.end} aria-label="To" onChange={(e) => update(r.key, { end: e.target.value })} />
                    <span className="ka-hours__modes">
                      {MODES.map((m) => (
                        <label key={m} className="ka-check">
                          <input
                            type="checkbox"
                            checked={r.modes.includes(m)}
                            onChange={(e) => update(r.key, { modes: e.target.checked ? [...r.modes, m] : r.modes.filter((x) => x !== m) })}
                          />
                          <span>{SESSION_MODE_LABELS[m]}</span>
                        </label>
                      ))}
                    </span>
                    <button type="button" className="ka-icon-btn ka-icon-btn--sm" aria-label="Remove this block" onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}>
                      ×
                    </button>
                  </div>
                ))}
              </div>
              <button type="button" className="ka-link-btn" onClick={() => add(weekday)}>
                Add hours
              </button>
            </li>
          );
        })}
      </ul>
      <div className="ka-button-row">
        <Button type="button" variant="ghost" size="sm" onClick={copyMonday}>
          Copy Monday to Tue–Fri
        </Button>
        <Button type="submit" variant="primary" loading={pending}>
          Save working hours
        </Button>
      </div>
    </form>
  );
}

export function AddTimeOffDialog({ clinicianId, today }: { clinicianId: string; today: string }) {
  return (
    <ActionDialog label="Add time off" icon="plus" title="Add time off" description="Whole days. Online booking won't offer these days; existing sessions stay as they are." action={addTimeOffAction} hidden={{ clinicianId }} submitLabel="Add">
      {(errors) => (
        <>
          <div className="ka-form-grid">
            <TextField label="First day" name="from" type="date" defaultValue={today} min={today} required error={errors.from} />
            <TextField label="Last day" name="to" type="date" defaultValue={today} min={today} required error={errors.to} />
          </div>
          <TextField label="Label" name="label" optional maxLength={80} placeholder="Leave" error={errors.label} hint="Visible to the team. Keep it general." />
        </>
      )}
    </ActionDialog>
  );
}

export function RemoveTimeOffButton({ id }: { id: string }) {
  return (
    <span className="ka-inline-form">
      <ActionForm action={removeTimeOffAction} hidden={{ timeOffId: id }} submitLabel="Remove">
        {() => null}
      </ActionForm>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Booking page settings
// ---------------------------------------------------------------------------
export function BookingPageForm({ page, scope, practiceSlug, origin }: { page: BookingPageSettings; scope: "clinician" | "practice"; practiceSlug: string; origin: string }) {
  const [state, formAction, pending] = useActionState(saveBookingPageAction, { status: "idle" } as FormState);
  const [slug, setSlug] = useState(page.slug);
  const handled = useRef<FormState | null>(null);
  useEffect(() => {
    if (state.status === "ok" && handled.current !== state) {
      handled.current = state;
      toast(state.message ?? "Saved.");
    }
  }, [state]);
  const errors = state.fieldErrors ?? {};
  const url = scope === "practice" ? `${origin}/book/${practiceSlug}` : `${origin}/book/${practiceSlug}/${slug}`;

  return (
    <form action={formAction} className="ka-stack">
      <input type="hidden" name="scope" value={scope} />
      {page.clinicianId && <input type="hidden" name="clinicianId" value={page.clinicianId} />}
      {page.id && <input type="hidden" name="pageId" value={page.id} />}
      <FormMessage status={state.status} message={state.status === "error" ? state.message : undefined} />
      <label className="ka-check ka-check--strong">
        <input type="checkbox" name="enabled" defaultChecked={page.enabled} />
        <span>{scope === "practice" ? "List the practice's clinicians on one booking page" : "Let people request sessions online"}</span>
      </label>
      {scope === "clinician" && (
        <TextField
          label="Page link"
          name="slug"
          value={slug}
          onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))}
          maxLength={60}
          error={errors.slug}
          hint={<span className="ka-mono">{url}</span>}
        />
      )}
      {scope === "practice" && (
        <p className="ka-muted ka-small">
          Link: <span className="ka-mono">{url}</span>. Only clinicians who turn on their own page are listed.
        </p>
      )}
      <TextAreaField label="Introduction" name="intro" optional defaultValue={page.intro} maxLength={600} error={errors.intro} hint="A line or two shown on the page, for example languages you work in." />
      {scope === "clinician" && (
        <>
          <div className="ka-form-grid">
            <TextField label="Session length (min)" name="sessionMinutes" type="number" min={15} max={240} step={5} defaultValue={page.sessionMinutes} error={errors.sessionMinutes} />
            <TextField label="Gap between sessions (min)" name="bufferMinutes" type="number" min={0} max={120} step={5} defaultValue={page.bufferMinutes} error={errors.bufferMinutes} />
            <TextField label="Minimum notice (hours)" name="minNoticeHours" type="number" min={0} max={336} defaultValue={page.minNoticeHours} error={errors.minNoticeHours} />
            <TextField label="Book up to (days ahead)" name="maxDaysAhead" type="number" min={1} max={120} defaultValue={page.maxDaysAhead} error={errors.maxDaysAhead} />
          </div>
          <fieldset className="ka-fieldset">
            <legend>Ways to meet offered online</legend>
            <div className="ka-day-checks">
              {MODES.map((m) => (
                <label key={m} className="ka-check">
                  <input type="checkbox" name="modes" value={m} defaultChecked={page.modes.includes(m)} />
                  <span>{SESSION_MODE_LABELS[m]}</span>
                </label>
              ))}
            </div>
            {errors.modes && <small className="ka-field__error">{errors.modes}</small>}
          </fieldset>
        </>
      )}
      {scope === "practice" && (
        <>
          <input type="hidden" name="sessionMinutes" value={50} />
          <input type="hidden" name="modes" value="in_person" />
        </>
      )}
      <div className="ka-button-row">
        <Button type="submit" variant="primary" loading={pending}>
          Save booking page
        </Button>
        {page.enabled && page.id && (
          <a className="ka-link-btn" href={url} target="_blank" rel="noreferrer">
            Open page
          </a>
        )}
      </div>
    </form>
  );
}
