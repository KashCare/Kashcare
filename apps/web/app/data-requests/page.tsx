import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { DemoOnly } from "./gate";
import { first, UUID } from "../calendar/schedule-gate";
import PracticeShell from "@/app/components/practice/practice-shell";
import { DataRequestsView } from "@/app/components/practice/data-rights-views";
import { LoadFailed, PageSkeleton, resolvePractice } from "@/app/components/practice/practice-gate";
import { Card, EmptyState } from "@/app/components/ui";
import { logError } from "@/app/lib/log";
import { indiaDate } from "@/app/lib/format";
import { getDataRequestsPage, getPrivacySettings } from "@/app/lib/server/data-rights";
import { isClinician, isFrontOffice } from "@/app/lib/server/practice-data";
import { TENANCY_ENABLED } from "@/app/lib/server/tenancy";

export const metadata = { title: "Data requests" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function DataRequestsPage({ searchParams }: { searchParams: SearchParams }) {
  if (!TENANCY_ENABLED) return <DemoOnly />;
  return (
    <PracticeShell active="privacy">
      <Suspense fallback={<PageSkeleton />}>
        <Requests searchParams={searchParams} />
      </Suspense>
    </PracticeShell>
  );
}

async function Requests({ searchParams }: { searchParams: SearchParams }) {
  const gate = await resolvePractice("/data-requests");
  if ("fallback" in gate) return gate.fallback;
  const { practice } = gate;
  if (!isFrontOffice(practice) && !isClinician(practice)) {
    return (
      <div className="ka-container">
        <Card>
          <EmptyState icon="lock" title="Data requests aren't available for your role" />
        </Card>
      </div>
    );
  }
  const params = await searchParams;
  const status = first(params.status);
  const filter = status === "closed" || status === "all" ? status : "open";
  const client = first(params.client);
  const now = new Date();
  const loaded = await Promise.all([
    getDataRequestsPage(practice, { filter, clientId: UUID.test(client) ? client : null }),
    getPrivacySettings(practice),
  ]).catch((error) => {
    unstable_rethrow(error);
    logError("data_requests.load_failed", error, { tenant_id: practice.tenantId });
    return null;
  });
  if (!loaded) return <LoadFailed what="data requests" />;
  const [data, settings] = loaded;
  return <DataRequestsView data={data} today={indiaDate(now)} retentionYears={settings.retentionYears} />;
}
