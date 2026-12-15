import { Suspense } from "react";
import { redirect, unstable_rethrow } from "next/navigation";
import PracticeShell from "@/app/components/practice/practice-shell";
import EpisodeView from "@/app/components/practice/episode-view";
import { LoadFailed, NoAccess, PageSkeleton, resolvePractice } from "@/app/components/practice/practice-gate";
import { logError } from "@/app/lib/log";
import { DataError, getEpisodePage } from "@/app/lib/server/practice-data";
import { TENANCY_ENABLED } from "@/app/lib/server/tenancy";

export const metadata = { title: "Episode · KashCare" };

type Params = Promise<{ id: string; episodeId: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const TABS = ["overview", "notes", "plan", "assessments"] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function EpisodePage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <PracticeShell active="clients">
      <Suspense fallback={<PageSkeleton />}>
        <Episode params={params} searchParams={searchParams} />
      </Suspense>
    </PracticeShell>
  );
}

async function Episode({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  if (!TENANCY_ENABLED) redirect("/clients");
  const { id, episodeId } = await params;
  const requested = (await searchParams).tab;
  const tab = TABS.find((t) => t === requested) ?? "overview";
  const gate = await resolvePractice(`/clients/${id}/episodes/${episodeId}`);
  if ("fallback" in gate) return gate.fallback;
  if (!UUID.test(id) || !UUID.test(episodeId)) return <NoAccess what="episode" />;

  const data = await getEpisodePage(gate.practice, id, episodeId, tab).catch((error: unknown) => {

    unstable_rethrow(error);
    if (error instanceof DataError && error.code === "42501") return null;
    logError("episodes.page_failed", error, { episode_id: episodeId });
    return "failed" as const;
  });
  if (data === "failed") return <LoadFailed what="this episode" />;
  if (!data) return <NoAccess what="episode" />;
  return <EpisodeView data={data} />;
}
