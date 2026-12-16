import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import PractitionerHome from "../components/home/practitioner-home";
import PracticeShell from "@/app/components/practice/practice-shell";
import TodayView from "../components/practice/today-view";
import { LoadFailed, PageSkeleton, resolvePractice } from "../components/practice/practice-gate";
import { logError } from "@/app/lib/log";
import { getToday, indiaToday } from "@/app/lib/server/practice-data";
import { TENANCY_ENABLED } from "@/app/lib/server/tenancy";

export default function DashboardPage() {
  // Without the practice database the demo dashboard stays exactly as it was.
  if (!TENANCY_ENABLED) return <PractitionerHome />;
  return (
    <PracticeShell active="home">
      <Suspense fallback={<PageSkeleton />}>
        <Today />
      </Suspense>
    </PracticeShell>
  );
}

async function Today() {
  const gate = await resolvePractice("/dashboard");
  if ("fallback" in gate) return gate.fallback;
  const data = await getToday(gate.practice, indiaToday()).catch((error) => {
    unstable_rethrow(error);
    logError("today.load_failed", error, { tenant_id: gate.practice.tenantId });
    return null;
  });
  return data ? <TodayView data={data} now={new Date()} /> : <LoadFailed what="today's overview" />;
}
