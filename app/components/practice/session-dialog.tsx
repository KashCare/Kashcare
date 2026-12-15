"use client";

import Link from "next/link";
import { useState, type CSSProperties } from "react";
import { Badge, Button, Dialog, type BadgeTone } from "../ui";
import { ActionForm } from "./action-dialog";
import { TextAreaField, TextField } from "./form-controls";
import { cancelSessionAction, recordOutcomeAction, rescheduleSessionAction, setAttendanceAction } from "@/app/calendar/actions";
import { formatDay, formatTime } from "@/app/lib/format";
import { SESSION_MODE_LABELS, SESSION_STATUS_LABELS, type CalendarSession, type SessionStatus } from "@/app/lib/practice-types";
import { at, istDateOf, istTimeOf, minutesBetween } from "@/app/lib/schedule";

export const STATUS_TONE: Record<SessionStatus, BadgeTone> = {
  scheduled: "primary",
  completed: "success",
  cancelled: "neutral",
  no_show: "warning",
  rescheduled: "neutral",
};

export function sessionTitle(s: CalendarSession) {
  if (s.participants.length === 0) return s.kind === "group" ? "Group session" : "Session";
  if (s.kind === "group") return `Group · ${s.participants.length} clients`;
  return s.participants[0].name;
}

/** A session in the calendar grid or agenda: a button that opens its details. */
export function SessionBlock({
  session,
  now,
  style,
  compact = false,
  showClinician = false,
}: {
  session: CalendarSession;
  now: string;
  style?: CSSProperties;
  compact?: boolean;
  showClinician?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const label = `${formatTime(session.startsAt)}, ${sessionTitle(session)}, ${SESSION_STATUS_LABELS[session.status]}`;
  return (
    <>
      <button
        type="button"
        className={`ka-cal-session is-${session.status}${session.kind === "group" ? " is-group" : ""}${compact ? " is-compact" : ""}`}
        style={style}
        onClick={() => setOpen(true)}
        aria-label={label}
        aria-haspopup="dialog"
      >
        <strong>{sessionTitle(session)}</strong>
        <span>
          {formatTime(session.startsAt)} · {SESSION_MODE_LABELS[session.mode]}
          {showClinician && session.clinicianName ? ` · ${session.clinicianName}` : ""}
        </span>
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={sessionTitle(session)} description={`${formatDay(session.startsAt)}, ${formatTime(session.startsAt)}–${formatTime(session.endsAt)}`}>
        {open && <SessionDetails session={session} now={now} onDone={() => setOpen(false)} />}
      </Dialog>
    </>
  );
}

type Mode = "view" | "reschedule" | "cancel";

function SessionDetails({ session, now, onDone }: { session: CalendarSession; now: string; onDone: () => void }) {
  const [mode, setMode] = useState<Mode>("view");
  const started = at(session.startsAt) <= at(now);
  const scheduled = session.status === "scheduled";

  if (mode === "reschedule") {
    return (
      <ActionForm action={rescheduleSessionAction} hidden={{ sessionId: session.id }} submitLabel="Move session" onDone={onDone} onCancel={() => setMode("view")}>
        {(errors) => (
          <>
            <div className="ka-form-grid">
              <TextField label="New date" name="date" type="date" defaultValue={istDateOf(session.startsAt)} required error={errors.date} />
              <TextField label="New start time" name="time" type="time" step={300} defaultValue={istTimeOf(session.startsAt)} required error={errors.time} />
              <TextField label="Length (minutes)" name="minutes" type="number" min={15} max={240} step={5} defaultValue={minutesBetween(session.startsAt, session.endsAt)} error={errors.minutes} />
            </div>
            <TextField label="Reason" name="reason" optional maxLength={500} placeholder="For example: client asked to move" error={errors.reason} />
            <p className="ka-muted ka-small">The original time stays in the history as “rescheduled”.</p>
          </>
        )}
      </ActionForm>
    );
  }

  if (mode === "cancel") {
    return (
      <ActionForm action={cancelSessionAction} hidden={{ sessionId: session.id }} submitLabel="Cancel session" danger onDone={onDone} onCancel={() => setMode("view")}>
        {(errors) => (
          <>
            <TextAreaField label="Reason" name="reason" required maxLength={500} error={errors.reason} hint="Recorded in the audit trail. Don't include clinical details." />
            {session.seriesId && (
              <label className="ka-check">
                <input type="checkbox" name="following" />
                <span>Also cancel the later sessions in this series</span>
              </label>
            )}
          </>
        )}
      </ActionForm>
    );
  }

  return (
    <div className="ka-stack">
      <dl className="ka-details">
        <div>
          <dt>Status</dt>
          <dd>
            <Badge tone={STATUS_TONE[session.status]}>{SESSION_STATUS_LABELS[session.status]}</Badge>
          </dd>
        </div>
        <div>
          <dt>How</dt>
          <dd>
            {SESSION_MODE_LABELS[session.mode]}
            {session.locationName ? ` · ${session.locationName}` : ""}
          </dd>
        </div>
        <div>
          <dt>Clinician</dt>
          <dd>{session.clinicianName ?? "—"}</dd>
        </div>
        <div>
          <dt>Repeats</dt>
          <dd>{session.seriesId ? "Part of a series" : "No"}</dd>
        </div>
        {session.cancelReason && (
          <div className="ka-details__wide">
            <dt>Cancellation reason</dt>
            <dd>{session.cancelReason}</dd>
          </div>
        )}
      </dl>

      <ul className="ka-list ka-session-people" aria-label="Clients">
        {session.participants.map((p) => (
          <li key={p.clientId} className="ka-list-row">
            <span className="ka-min0">
              <Link className="ka-row-link" href={`/clients/${p.clientId}`}>
                {p.name}
              </Link>
              <span className="ka-row-sub">
                {p.code} · {p.attendance === "expected" ? "Expected" : p.attendance === "attended" ? "Attended" : p.attendance === "no_show" ? "Didn't attend" : "Cancelled"}
              </span>
            </span>
            {session.kind === "group" && started && session.status !== "cancelled" && p.attendance !== "cancelled" && (
              <AttendanceButtons sessionId={session.id} clientId={p.clientId} current={p.attendance} />
            )}
          </li>
        ))}
        {session.participants.length === 0 && <li className="ka-list-row ka-muted">{"Client details are only shown to the client's care team."}</li>}
      </ul>

      <div className="ka-button-row ka-session-actions">
        {scheduled && (
          <>
            <Button variant="secondary" size="sm" icon="calendar" onClick={() => setMode("reschedule")}>
              Reschedule
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setMode("cancel")}>
              Cancel session
            </Button>
          </>
        )}
        {started && (session.status === "scheduled" || session.status === "no_show") && (
          <OutcomeButton sessionId={session.id} outcome="completed" label="Mark completed" onDone={onDone} />
        )}
        {started && (session.status === "scheduled" || session.status === "completed") && (
          <OutcomeButton sessionId={session.id} outcome="no_show" label="Mark no-show" onDone={onDone} />
        )}
      </div>
      {!started && scheduled && <p className="ka-muted ka-small">You can mark it completed or a no-show once it has started.</p>}
    </div>
  );
}

function OutcomeButton({ sessionId, outcome, label, onDone }: { sessionId: string; outcome: "completed" | "no_show"; label: string; onDone: () => void }) {
  return (
    <div className="ka-inline-form">
      <ActionForm action={recordOutcomeAction} hidden={{ sessionId, outcome }} submitLabel={label} onDone={onDone}>
        {() => null}
      </ActionForm>
    </div>
  );
}

function AttendanceButtons({ sessionId, clientId, current }: { sessionId: string; clientId: string; current: string }) {
  return (
    <span className="ka-button-row ka-inline-form">
      {current !== "attended" && (
        <ActionForm action={setAttendanceAction} hidden={{ sessionId, clientId, attendance: "attended" }} submitLabel="Attended">
          {() => null}
        </ActionForm>
      )}
      {current !== "no_show" && (
        <ActionForm action={setAttendanceAction} hidden={{ sessionId, clientId, attendance: "no_show" }} submitLabel="Didn't attend">
          {() => null}
        </ActionForm>
      )}
    </span>
  );
}
