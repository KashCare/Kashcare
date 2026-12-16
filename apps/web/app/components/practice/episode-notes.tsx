"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge, Button, Card, Dialog, EmptyState } from "../ui";
import { Icon } from "../home/icons";
import { formatDateTime, formatShortDate, formatTime } from "@/app/lib/format";
import { NOTE_TEMPLATE_LABELS, type EpisodePageData, type EpisodeTab, type NoteSummary, type SessionNoteTemplate } from "@/app/lib/practice-types";
import { SelectField } from "./form-controls";

const TABS: { id: EpisodeTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "notes", label: "Notes" },
  { id: "plan", label: "Treatment plan" },
  { id: "assessments", label: "Assessments" },
];

const base = (data: EpisodePageData) => `/clients/${data.episode.clientId}/episodes/${data.episode.id}`;
export const tabHref = (data: EpisodePageData, tab: EpisodeTab) => (tab === "overview" ? base(data) : `${base(data)}?tab=${tab}`);
export const noteHref = (clientId: string, episodeId: string, noteId: string) => `/clients/${clientId}/episodes/${episodeId}/notes/${noteId}`;

/** Tabs are links, so each is its own URL and only its data is loaded (and logged). */
export function EpisodeTabs({ data }: { data: EpisodePageData }) {
  const drafts = data.notes.filter((n) => n.status === "draft" && n.authorId === data.practice.userId).length;
  return (
    <nav className="ka-pills ka-episode-tabs" aria-label="Episode sections">
      {TABS.map((tab) => (
        <Link key={tab.id} href={tabHref(data, tab.id)} className="ka-pill" aria-current={data.tab === tab.id ? "page" : undefined} scroll={false}>
          {tab.label}
          {tab.id === "notes" && drafts > 0 && (
            <span className="ka-pill__count" aria-label={`${drafts} of your drafts`}>
              {drafts}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}

function rowHref(data: EpisodePageData, note: NoteSummary) {
  return note.template === "intake" && !note.amendsNoteId ? base(data) : noteHref(data.episode.clientId, data.episode.id, note.id);
}

function NoteRow({ data, note, amendment }: { data: EpisodePageData; note: NoteSummary; amendment?: boolean }) {
  const when = note.sessionStartsAt ? `Session ${formatShortDate(note.sessionStartsAt)}, ${formatTime(note.sessionStartsAt)}` : `Written ${formatDateTime(note.createdAt)}`;
  return (
    <li className={`ka-list-row${amendment ? " ka-note-row--amendment" : ""}`}>
      <Icon name={amendment ? "edit" : "notes"} />
      <span className="ka-min0">
        <Link className="ka-row-link" href={rowHref(data, note)}>
          {amendment ? "Amendment" : NOTE_TEMPLATE_LABELS[note.template]}
        </Link>
        <span className="ka-row-sub">
          {amendment ? `Written ${formatDateTime(note.createdAt)}` : when} · {note.authorName ?? "Clinician"}
          {note.signedAt ? ` · signed ${formatDateTime(note.signedAt)}` : ""}
        </span>
      </span>
      <Badge tone={note.status === "signed" ? "success" : "warning"}>{note.status === "signed" ? "Signed" : "Draft"}</Badge>
    </li>
  );
}

/** Notes newest first, each followed by its amendments. */
export function NoteList({ data, limit }: { data: EpisodePageData; limit?: number }) {
  const primary = data.notes.filter((n) => !n.amendsNoteId);
  const shown = limit ? primary.slice(0, limit) : primary;
  if (primary.length === 0) return <EmptyState icon="notes" title="No notes yet" description={limit ? undefined : "Notes you write for this episode will appear here."} />;
  return (
    <ul className="ka-list">
      {shown.flatMap((note) => [
        <NoteRow key={note.id} data={data} note={note} />,
        ...(limit
          ? []
          : data.notes
              .filter((a) => a.amendsNoteId === note.id)
              .reverse()
              .map((a) => <NoteRow key={a.id} data={data} note={a} amendment />)),
      ])}
    </ul>
  );
}

export function NotesTab({ data }: { data: EpisodePageData }) {
  const canWrite = data.practice.roles.includes("clinician") && data.episode.status !== "closed";
  const unwritten = (data.sessionOptions ?? []).filter((s) => !s.noteId && new Date(s.startsAt) <= new Date());

  return (
    <div className="ka-stack">
      {canWrite && unwritten.length > 0 && (
        <Card title="Sessions without a note" description="From the last 60 days" padded={false}>
          <ul className="ka-list">
            {unwritten.map((s) => (
              <li key={s.sessionId} className="ka-list-row">
                <Icon name="calendar" />
                <span className="ka-min0">
                  <strong>
                    {formatShortDate(s.startsAt)}, {formatTime(s.startsAt)}
                  </strong>
                  <span className="ka-row-sub">{s.clinicianName ?? "Clinician"}</span>
                </span>
                <Button size="sm" variant="secondary" href={`${base(data)}/notes/new?session=${s.sessionId}`}>
                  Write note
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card
        title="Notes"
        description="Signed notes are locked. To correct one, open it and add an amendment."
        action={canWrite ? <NewNoteButton data={data} /> : null}
        padded={false}
      >
        <NoteList data={data} />
      </Card>
    </div>
  );
}

const TEMPLATE_CHOICES: { id: SessionNoteTemplate; label: string; hint: string }[] = [
  { id: "soap", label: "SOAP", hint: "Subjective, Objective, Assessment, Plan" },
  { id: "dap", label: "DAP", hint: "Data, Assessment, Plan" },
  { id: "free_form", label: "Free text", hint: "One open section" },
];

function NewNoteButton({ data }: { data: EpisodePageData }) {
  const [open, setOpen] = useState(false);
  const [template, setTemplate] = useState<SessionNoteTemplate>("soap");
  const options = (data.sessionOptions ?? []).filter((s) => !s.noteId);
  const [session, setSession] = useState(options[0]?.sessionId ?? "");
  const href = `${base(data)}/notes/new?template=${template}${session ? `&session=${session}` : ""}`;

  return (
    <>
      <Button size="sm" variant="primary" icon="plus" onClick={() => setOpen(true)}>
        New note
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="New session note"
        footer={
          <div className="ka-button-row ka-form-actions">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" href={href}>
              Start writing
            </Button>
          </div>
        }
      >
        <div className="ka-stack">
          <fieldset className="ka-fieldset">
            <legend>Template</legend>
            <div className="ka-role-options">
              {TEMPLATE_CHOICES.map((choice) => (
                <label key={choice.id} className={`ka-role-option${template === choice.id ? " is-selected" : ""}`}>
                  <input type="radio" name="template" value={choice.id} checked={template === choice.id} onChange={() => setTemplate(choice.id)} />
                  <span>
                    <strong>{choice.label}</strong>
                    <small>{choice.hint}</small>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <SelectField label="Session" value={session} onChange={(event) => setSession(event.target.value)} hint="Sessions that already have a note aren't listed.">
            <option value="">Not linked to a session</option>
            {options.map((s) => (
              <option key={s.sessionId} value={s.sessionId}>
                {formatShortDate(s.startsAt)}, {formatTime(s.startsAt)}
                {new Date(s.startsAt) > new Date() ? " (upcoming)" : ""}
              </option>
            ))}
          </SelectField>
        </div>
      </Dialog>
    </>
  );
}
