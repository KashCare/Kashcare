"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { logError, logEvent, userMessage } from "@/app/lib/log";
import { db } from "@/app/lib/server/tenancy";
import { getPractice, isClinician } from "@/app/lib/server/practice-data";
import { hasText, NOTE_SCHEMAS, sessionTemplate } from "@/app/lib/validation/notes";
import { issuesToFieldErrors, reasonSchema } from "@/app/lib/validation/clients";
import type { FormState } from "../../../actions";

/**
 * Session notes. Drafts are saved as the author writes; signing locks the
 * note for good (the database enforces this). Corrections to a signed note
 * are new notes that amend it. Note text is never logged.
 */

const uuid = z.uuid();
const denied = { status: "error", message: "You don't have permission to do that." } as const;

const saveInput = z.object({
  clientId: uuid,
  episodeId: uuid,
  noteId: uuid.nullable(),
  template: sessionTemplate,
  sessionId: uuid.nullable(),
  amendsNoteId: uuid.nullable(),
  sign: z.boolean(),
});

export type NoteSaveResult = FormState & { noteId?: string; signed?: boolean; savedAt?: string };

export async function saveNoteAction(input: z.input<typeof saveInput> & { content: unknown }): Promise<NoteSaveResult> {
  const practice = await getPractice();
  const target = saveInput.safeParse(input);
  if (!practice || !target.success || !isClinician(practice)) return denied;
  const { clientId, episodeId, noteId, template, sessionId, amendsNoteId, sign } = target.data;

  const parsed = NOTE_SCHEMAS[template].safeParse(input.content);
  if (!parsed.success) return { status: "error", message: "Please fix the highlighted sections.", fieldErrors: issuesToFieldErrors(parsed.error) };
  const content = parsed.data;
  if (sign && !hasText(content)) return { status: "error", message: "Write something in the note before signing it." };

  const kc = await db();
  let id = noteId;
  if (id === null) {
    // Nothing typed yet: no need to create an empty draft.
    if (!hasText(content)) return { status: "idle" };
    id = randomUUID();
    const { error } = await kc.from("notes").insert({
      id,
      tenant_id: practice.tenantId,
      client_id: clientId,
      episode_id: episodeId,
      author_id: practice.userId,
      session_id: amendsNoteId ? null : sessionId,
      amends_note_id: amendsNoteId,
      template: amendsNoteId ? "free_form" : template,
      content,
    });
    if (error) {
      logError("notes.create_failed", error, { episode_id: episodeId });
      return { status: "error", message: userMessage(error, "We couldn't save the note. Your text is still here; try again.") };
    }
    logEvent("notes.created", { note_id: id, episode_id: episodeId });
  } else {
    const { error, count } = await kc.from("notes").update({ content }, { count: "exact" }).eq("id", id);
    if (error || !count) {
      if (error) logError("notes.update_failed", error, { note_id: id });
      return { status: "error", noteId: id, message: userMessage(error, "This note can no longer be edited. It may have been signed.") };
    }
  }

  if (sign) {
    const { error } = await kc.rpc("sign_note", { p_note: id });
    if (error) {
      logError("notes.sign_failed", error, { note_id: id });
      return { status: "error", noteId: id, message: userMessage(error, "Saved, but we couldn't sign the note.") };
    }
    logEvent("notes.signed", { note_id: id });
    revalidatePath(`/clients/${clientId}/episodes/${episodeId}`);
    revalidatePath("/dashboard");
  }
  return { status: "ok", noteId: id, signed: sign, savedAt: new Date().toISOString(), message: sign ? "Note signed and locked." : undefined };
}

/** Discards a draft (a soft delete with a reason; the audit trail keeps it). */
export async function discardNoteAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const practice = await getPractice();
  const ids = z.object({ clientId: uuid, episodeId: uuid, noteId: uuid }).safeParse(Object.fromEntries(formData));
  if (!practice || !ids.success || !isClinician(practice)) return denied;
  const reason = reasonSchema.safeParse(formData.get("reason") ?? "");
  if (!reason.success) return { status: "error", fieldErrors: { reason: reason.error.issues[0].message } };

  const { error } = await (await db()).rpc("soft_delete", { p_entity: "notes", p_id: ids.data.noteId, p_reason: reason.data });
  if (error) {
    logError("notes.discard_failed", error, { note_id: ids.data.noteId });
    return { status: "error", message: userMessage(error, "We couldn't discard the draft.") };
  }
  revalidatePath(`/clients/${ids.data.clientId}/episodes/${ids.data.episodeId}`);
  revalidatePath("/dashboard");
  redirect(`/clients/${ids.data.clientId}/episodes/${ids.data.episodeId}?tab=notes`);
}
