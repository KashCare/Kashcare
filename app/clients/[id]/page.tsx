import { Suspense } from "react";
import { redirect, unstable_rethrow } from "next/navigation";
import PracticeShell from "@/app/components/practice/practice-shell";
import ClientProfileView from "@/app/components/practice/client-profile-view";
import { LoadFailed, NoAccess, PageSkeleton, resolvePractice } from "@/app/components/practice/practice-gate";
import { logError } from "@/app/lib/log";
import { DataError, getClientProfile, indiaToday } from "@/app/lib/server/practice-data";
import { TENANCY_ENABLED } from "@/app/lib/server/tenancy";

export const metadata = { title: "Client · KashCare" };

type Params = Promise<{ id: string }>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function ClientPage({ params }: { params: Params }) {
  return (
    <PracticeShell active="clients">
      <Suspense fallback={<PageSkeleton />}>
        <Profile params={params} />
      </Suspense>
    </PracticeShell>
  );
}

async function Profile({ params }: { params: Params }) {
  // The demo workspace keeps its single clients screen.
  if (!TENANCY_ENABLED) redirect("/clients");
  const { id } = await params;
  const gate = await resolvePractice(`/clients/${id}`);
  if ("fallback" in gate) return gate.fallback;
  if (!UUID.test(id)) return <NoAccess what="client" />;

  const data = await getClientProfile(gate.practice, id).catch((error: unknown) => {

    unstable_rethrow(error);
    if (error instanceof DataError && error.code === "42501") return null;
    logError("clients.profile_failed", error, { client_id: id });
    return "failed" as const;
  });
  if (data === "failed") return <LoadFailed what="this client" />;
  if (!data) return <NoAccess what="client" />;
  return <ClientProfileView data={data} today={indiaToday()} />;
}
