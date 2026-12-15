import { Suspense } from "react";
import { redirect, unstable_rethrow } from "next/navigation";
import PracticeShell from "@/app/components/practice/practice-shell";
import NoteEditor from "@/app/components/practice/note-editor";
import { LoadFailed, NoAccess, PageSkeleton, resolvePractice } from "@/app/components/practice/practice-gate";
import { logError } from "@/app/lib/log";
import { DataError, getNotePage } from "@/app/lib/server/practice-data";
import { TENANCY_ENABLED } from "@/app/lib/server/tenancy";
import type { SessionNoteTemplate } from "@/app/lib/practice-types";

export const metadata = { title: "Session note · KashCare" };

type Params = Promise<{ id: string; episodeId: string; noteId: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";

export default function NotePage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <PracticeShell active="sessions">
      <Suspense fallback={<PageSkeleton />}>
        <Note params={params} searchParams={searchParams} />
      </Suspense>
    </PracticeShell>
  );
}

async function Note({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  if (!TENANCY_ENABLED) redirect("/sessions");
  const { id, episodeId, noteId } = await params;
  const query = await searchParams;
  const gate = await resolvePractice(`/clients/${id}/episodes/${episodeId}/notes/${noteId}`);
  if ("fallback" in gate) return gate.fallback;

  const isNew = noteId === "new";
  if (!UUID.test(id) || !UUID.test(episodeId) || (!isNew && !UUID.test(noteId))) return <NoAccess what="episode" />;

  const template = first(query.template);
  const session = first(query.session);
  const amends = first(query.amends);
  const draft = {
    template: (template === "dap" || template === "free_form" ? template : "soap") as SessionNoteTemplate,
    sessionId: UUID.test(session) ? session : null,
    amendsNoteId: UUID.test(amends) ? amends : null,
  };

  const data = await getNotePage(gate.practice, id, episodeId, isNew ? null : noteId, draft).catch((error: unknown) => {

    unstable_rethrow(error);
    if (error instanceof DataError && error.code === "42501") return null;
    logError("notes.page_failed", error, { episode_id: episodeId });
    return "failed" as const;
  });
  if (data === "failed") return <LoadFailed what="this note" />;
  if (!data) return <NoAccess what="episode" />;
  return <NoteEditor data={data} />;
}
