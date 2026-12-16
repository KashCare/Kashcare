"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Badge, Button, Card, Dialog, toast } from "../ui";
import { Icon } from "../home/icons";
import { discardNoteAction, saveNoteAction } from "@/app/clients/[id]/episodes/[episodeId]/note-actions";
import { formatDate, formatDateTime, formatTime, savedAgo } from "@/app/lib/format";
import { GOAL_STATUS_LABELS, NOTE_TEMPLATE_LABELS, type NoteContent, type NoteDetail, type NotePageData, type SessionNoteTemplate } from "@/app/lib/practice-types";
import { emptyNote, hasText, NOTE_SECTIONS, readNote } from "@/app/lib/validation/notes";
import { ActionDialog } from "./action-dialog";
import { FormMessage, TextAreaField } from "./form-controls";

const AUTOSAVE_MS = 3000;

const asSessionTemplate = (template: NoteDetail["template"]): SessionNoteTemplate =>
  template === "soap" || template === "dap" ? template : "free_form";

export default function NoteEditor({ data }: { data: NotePageData }) {
  const { note, parent, episode } = data;
  const episodeHref = `/clients/${episode.clientId}/episodes/${episode.id}`;
  const isAmendment = Boolean(note?.amendsNoteId ?? data.draft.amendsNoteId);
  const template: SessionNoteTemplate = note ? asSessionTemplate(note.template) : isAmendment ? "free_form" : data.draft.template;
  const sessionId = note?.sessionId ?? data.draft.sessionId;
  const session = data.sessionOptions.find((s) => s.sessionId === sessionId);
  const title = isAmendment ? "Amendment" : NOTE_TEMPLATE_LABELS[note?.template ?? template];

  return (
    <div className="ka-container ka-note-page">
      <nav className="ka-breadcrumb" aria-label="Breadcrumb">
        <Link href="/clients">Clients</Link>
        <Icon name="chevron-right" />
        <Link href={`/clients/${episode.clientId}`}>{data.clientName}</Link>
        <Icon name="chevron-right" />
        <Link href={`${episodeHref}?tab=notes`}>Episode from {formatDate(episode.startDate)}</Link>
      </nav>

      <header className="ka-client-head ka-client-head--episode">
        <div className="ka-client-head__main">
          <h1>{title}</h1>
          <p className="ka-client-head__meta">
            <span>{data.clientName}</span>
            <span className="ka-num">{data.clientCode}</span>
            {session && (
              <span>
                Session {formatDate(session.startsAt)}, {formatTime(session.startsAt)}
              </span>
            )}
            {note && <span>By {note.authorName ?? "clinician"}</span>}
          </p>
        </div>
        {note?.status === "signed" && data.canAmend && (
          <div className="ka-button-row ka-client-head__actions">
            <Button variant="secondary" icon="edit" href={`${episodeHref}/notes/new?amends=${note.id}`}>
              Add amendment
            </Button>
          </div>
        )}
      </header>

      {parent && <ParentNote parent={parent} episodeHref={episodeHref} />}

      {data.canWrite ? (
        <Editor key={note?.id ?? "new"} data={data} template={template} sessionId={sessionId} />
      ) : note ? (
        <ReadOnlyNote data={data} note={note} template={template} />
      ) : (
        <Card padded>
          <p className="ka-muted">{"You can't write notes for this episode."}</p>
        </Card>
      )}

      {data.amendments.length > 0 && (
        <section className="ka-stack" aria-labelledby="amendments-title">
          <h2 id="amendments-title" className="ka-subhead">
            Amendments
          </h2>
          {data.amendments.map((a) => (
            <Card key={a.id} title={`Amendment by ${a.authorName ?? "clinician"}`} description={a.signedAt ? `Signed ${formatDateTime(a.signedAt)}` : "Draft"} padded>
              <p className="ka-prose">{typeof a.content.text === "string" ? a.content.text : ""}</p>
            </Card>
          ))}
        </section>
      )}
    </div>
  );
}

function ParentNote({ parent, episodeHref }: { parent: NoteDetail; episodeHref: string }) {
  const template = asSessionTemplate(parent.template);
  const content = readNote(template, parent.content);
  return (
    <Card
      className="ka-note-parent"
      title={`Amending: ${NOTE_TEMPLATE_LABELS[parent.template]}`}
      description={`Signed ${formatDateTime(parent.signedAt)} by ${parent.authorName ?? "clinician"}. The original stays unchanged.`}
      padded
    >
      {parent.template === "intake" ? (
        <p>
          <Link className="ka-link-btn" href={episodeHref}>
            Open the signed intake
          </Link>
        </p>
      ) : (
        <NoteSections template={template} content={content} />
      )}
    </Card>
  );
}

function NoteSections({ template, content }: { template: SessionNoteTemplate; content: NoteContent }) {
  const values = content as unknown as Record<string, string>;
  return (
    <dl className="ka-details ka-details--stacked">
      {NOTE_SECTIONS[template].map((section) => (
        <div key={section.key}>
          {template !== "free_form" && <dt>{section.label}</dt>}
          <dd className="ka-prose">{values[section.key] || <span className="ka-muted">—</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

function ReadOnlyNote({ data, note, template }: { data: NotePageData; note: NoteDetail; template: SessionNoteTemplate }) {
  const content = readNote(template, note.content);
  const goals = data.goals.filter((g) => content.goalIds.includes(g.id));
  return (
    <Card
      title={note.status === "signed" ? "Signed note" : "Draft"}
      description={note.status === "signed" ? `Signed ${formatDateTime(note.signedAt)}. Signed notes can't be changed.` : `A draft by ${note.authorName ?? "another clinician"}. Only its author can edit it.`}
      action={<Badge tone={note.status === "signed" ? "success" : "warning"}>{note.status === "signed" ? "Signed" : "Draft"}</Badge>}
      padded
    >
      <NoteSections template={template} content={content} />
      {content.goalIds.length > 0 && (
        <>
          <h3 className="ka-subhead">Goals addressed</h3>
          {goals.length ? (
            <ul className="ka-chip-list">
              {goals.map((g) => (
                <li key={g.id}>
                  <Badge tone="info">{g.description}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="ka-muted">{content.goalIds.length} goal(s), visible to the care team.</p>
          )}
        </>
      )}
    </Card>
  );
}

type SaveState = { kind: "idle" } | { kind: "saving" } | { kind: "saved"; at: string } | { kind: "error"; message: string };

function Editor({ data, template, sessionId }: { data: NotePageData; template: SessionNoteTemplate; sessionId: string | null }) {
  const { note, episode } = data;
  const initial = note ? readNote(template, note.content) : emptyNote(template);
  const [content, setContent] = useState<NoteContent>(initial);
  const [noteId, setNoteId] = useState<string | null>(note?.id ?? null);
  const [saved, setSaved] = useState(JSON.stringify(initial));
  const [state, setState] = useState<SaveState>(note ? { kind: "saved", at: note.updatedAt } : { kind: "idle" });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [confirmSign, setConfirmSign] = useState(false);
  const [pending, startTransition] = useTransition();
  const [, setTick] = useState(0);
  const inFlight = useRef(false);
  const router = useRouter();
  const dirty = JSON.stringify(content) !== saved;
  const values = content as unknown as Record<string, string>;
  const episodeHref = `/clients/${episode.clientId}/episodes/${episode.id}`;

  const save = useCallback(
    (sign: boolean) => {
      if (inFlight.current && !sign) return;
      inFlight.current = true;
      const snapshot = content;
      setState({ kind: "saving" });
      startTransition(async () => {
        const result = await saveNoteAction({
          clientId: episode.clientId,
          episodeId: episode.id,
          noteId,
          template,
          sessionId,
          amendsNoteId: note?.amendsNoteId ?? data.draft.amendsNoteId,
          content: snapshot,
          sign,
        });
        inFlight.current = false;
        setConfirmSign(false);
        setFieldErrors(result.fieldErrors ?? {});
        if (result.noteId && result.noteId !== noteId) {
          setNoteId(result.noteId);
          // Give the new draft its own address without reloading the editor.
          window.history.replaceState(null, "", `${episodeHref}/notes/${result.noteId}`);
        }
        if (result.status === "error") {
          setState({ kind: "error", message: result.message ?? "We couldn't save the note." });
          return;
        }
        setSaved(JSON.stringify(snapshot));
        setState(result.status === "ok" ? { kind: "saved", at: result.savedAt ?? new Date().toISOString() } : { kind: "idle" });
        if (result.signed) {
          toast(result.message ?? "Note signed.");
          // Show the signed, read-only note.
          router.replace(`${episodeHref}/notes/${result.noteId}`);
          router.refresh();
        }
      });
    },
    [content, data.draft.amendsNoteId, episode.clientId, episode.id, episodeHref, note?.amendsNoteId, noteId, router, sessionId, template]
  );

  // Autosave a few seconds after typing stops.
  useEffect(() => {
    if (!dirty) return;
    const timer = setTimeout(() => save(false), AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [dirty, save]);

  // Warn before leaving with unsaved text.
  useEffect(() => {
    if (!dirty) return;
    const onLeave = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [dirty]);

  // Keep "saved 2 min ago" fresh.
  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 30_000);
    return () => clearInterval(timer);
  }, []);

  const status =
    state.kind === "saving"
      ? "Saving…"
      : state.kind === "error"
        ? "Not saved"
        : dirty
          ? "Unsaved changes"
          : state.kind === "saved"
            ? `Draft saved ${savedAgo(state.at)}`
            : "Nothing saved yet";

  return (
    <Card
      title={data.draft.amendsNoteId || note?.amendsNoteId ? "Your amendment" : "Draft"}
      description="Drafts save automatically and only you can see them until you sign. Signing locks the note."
      action={
        <span className={`ka-save-state${state.kind === "error" ? " is-error" : ""}`} role="status" aria-live="polite">
          {status}
        </span>
      }
      padded
    >
      <form
        className="ka-stack ka-note-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          save(false);
        }}
      >
        {state.kind === "error" && <FormMessage status="error" message={state.message} />}
        {NOTE_SECTIONS[template].map((section) => (
          <TextAreaField
            key={section.key}
            label={note?.amendsNoteId || data.draft.amendsNoteId ? "What needs correcting or adding" : section.label}
            hint={section.hint || undefined}
            rows={template === "free_form" ? 10 : 4}
            value={values[section.key] ?? ""}
            onChange={(event) => setContent((current) => ({ ...current, [section.key]: event.target.value }))}
            error={fieldErrors[section.key]}
            maxLength={20000}
          />
        ))}

        {data.goals.length > 0 && !(note?.amendsNoteId || data.draft.amendsNoteId) && (
          <fieldset className="ka-fieldset">
            <legend>Goals this session addressed</legend>
            <div className="ka-goal-picks">
              {data.goals
                .filter((g) => g.status === "active" || content.goalIds.includes(g.id))
                .map((goal) => {
                  const checked = content.goalIds.includes(goal.id);
                  return (
                    <label key={goal.id} className="ka-check">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setContent((current) => ({
                            ...current,
                            goalIds: checked ? current.goalIds.filter((id) => id !== goal.id) : [...current.goalIds, goal.id],
                          }))
                        }
                      />
                      <span>
                        {goal.description}
                        {goal.status !== "active" && <small className="ka-row-sub">{GOAL_STATUS_LABELS[goal.status]}</small>}
                      </span>
                    </label>
                  );
                })}
            </div>
          </fieldset>
        )}

        <div className="ka-button-row ka-form-actions ka-intake__actions">
          {noteId && (
            <ActionDialog
              label="Discard draft"
              title="Discard this draft?"
              description="The draft is removed from the episode. The audit trail records that it existed."
              action={discardNoteAction}
              hidden={{ clientId: episode.clientId, episodeId: episode.id, noteId }}
              submitLabel="Discard draft"
              variant="ghost"
              danger
            >
              {(errors) => <TextAreaField label="Reason" name="reason" error={errors.reason} maxLength={500} required />}
            </ActionDialog>
          )}
          <span className="ka-grow" />
          <Button type="submit" variant="secondary" loading={pending && !confirmSign} disabled={!dirty && state.kind !== "error"}>
            Save draft
          </Button>
          <Button type="button" variant="primary" icon="lock" disabled={pending || !hasText(content)} onClick={() => setConfirmSign(true)}>
            Sign and lock
          </Button>
        </div>
      </form>

      <Dialog
        open={confirmSign}
        onClose={() => setConfirmSign(false)}
        title="Sign this note?"
        description="Signing records your name and the time and locks the note. Later corrections are added as amendments."
        footer={
          <div className="ka-button-row ka-form-actions">
            <Button variant="ghost" onClick={() => setConfirmSign(false)} disabled={pending}>
              Keep editing
            </Button>
            <Button variant="primary" icon="lock" loading={pending} onClick={() => save(true)}>
              Sign and lock
            </Button>
          </div>
        }
      />
    </Card>
  );
}
