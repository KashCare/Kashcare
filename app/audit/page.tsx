import { Suspense } from "react";
import { unstable_rethrow } from "next/navigation";
import WorkspaceShell from "../components/workspace/workspace-shell";
import PracticeShell from "../components/practice/practice-shell";
import AuditView, { PAGE_SIZE } from "../components/practice/audit-view";
import { LoadFailed, PageSkeleton, resolvePractice } from "../components/practice/practice-gate";
import { Card, EmptyState } from "../components/ui";
import { readAuditFilters } from "@/app/lib/audit-filters";
import { logError } from "@/app/lib/log";
import { isAdmin, listAuditEvents, listMembers } from "@/app/lib/server/practice-data";
import { db, TENANCY_ENABLED } from "@/app/lib/server/tenancy";

export const metadata = { title: "Audit log" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function AuditPage({ searchParams }: { searchParams: SearchParams }) {
  if (!TENANCY_ENABLED) {
    return (
      <WorkspaceShell active="audit">
        <div className="ka-container">
          <Card>
            <EmptyState
              icon="lock"
              title="The audit log needs the practice database"
              description="You're using the demo workspace, which keeps sample data in this browser only. With the KashCare database connected, owners and clinic admins can see every access to client records here."
            />
          </Card>
        </div>
      </WorkspaceShell>
    );
  }
  return (
    <PracticeShell active="audit">
      <Suspense fallback={<PageSkeleton />}>
        <Audit searchParams={searchParams} />
      </Suspense>
    </PracticeShell>
  );
}

async function Audit({ searchParams }: { searchParams: SearchParams }) {
  const gate = await resolvePractice("/audit");
  if ("fallback" in gate) return gate.fallback;
  const { practice } = gate;
  if (!isAdmin(practice)) {
    return (
      <div className="ka-container">
        <Card>
          <EmptyState icon="lock" title="Only owners and clinic admins can view the audit log" />
        </Card>
      </div>
    );
  }

  const filters = readAuditFilters(await searchParams);
  const loaded = await Promise.all([
    listAuditEvents(practice, filters, { limit: PAGE_SIZE }),
    listMembers(practice.tenantId),
    filters.client
      ? (await db()).from("clients").select("client_code").eq("id", filters.client).maybeSingle<{ client_code: string }>()
      : Promise.resolve({ data: null }),
  ]).catch((error) => {
    unstable_rethrow(error);
    logError("audit.load_failed", error, { tenant_id: practice.tenantId });
    return null;
  });
  if (!loaded) return <LoadFailed what="the audit log" />;
  const [events, members, client] = loaded;
  return <AuditView events={events} filters={filters} members={members} clientLabel={client.data?.client_code ?? null} />;
}
