import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { DemoOnly, first, UUID } from "../schedule-gate";
import PracticeShell from "@/app/components/practice/practice-shell";
import { AvailabilityView } from "@/app/components/practice/schedule-views";
import { LoadFailed, PageSkeleton, resolvePractice } from "@/app/components/practice/practice-gate";
import { Card, EmptyState } from "@/app/components/ui";
import { logError } from "@/app/lib/log";
import { indiaDate } from "@/app/lib/format";
import { getAvailabilityPage } from "@/app/lib/server/schedule-data";
import { TENANCY_ENABLED } from "@/app/lib/server/tenancy";

export const metadata = { title: "Hours & booking page" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function AvailabilityPage({ searchParams }: { searchParams: SearchParams }) {
  if (!TENANCY_ENABLED) return <DemoOnly what="Working hours and online booking" />;
  return (
    <PracticeShell active="schedule">
      <Suspense fallback={<PageSkeleton />}>
        <Availability searchParams={searchParams} />
      </Suspense>
    </PracticeShell>
  );
}

/** The public origin for booking links (from the request, or the configured site URL). */
async function origin() {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

async function Availability({ searchParams }: { searchParams: SearchParams }) {
  const gate = await resolvePractice("/calendar/availability");
  if ("fallback" in gate) return gate.fallback;
  const { practice } = gate;
  const requested = first((await searchParams).clinician);
  const now = new Date();
  const loaded = await Promise.all([getAvailabilityPage(practice, UUID.test(requested) ? requested : "", now.toISOString()), origin()]).catch((error) => {
    unstable_rethrow(error);
    logError("availability.load_failed", error, { tenant_id: practice.tenantId });
    return null;
  });
  if (!loaded) return <LoadFailed what="working hours" />;
  const [data, base] = loaded;
  if (!data) {
    return (
      <div className="ka-container">
        <Card>
          <EmptyState icon="calendar" title="No clinicians to set hours for" description="Working hours and booking pages belong to clinicians. Invite one from the Team page." />
        </Card>
      </div>
    );
  }
  return <AvailabilityView data={data} today={indiaDate(now)} origin={base} />;
}
