import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { DemoOnly } from "../schedule-gate";
import PracticeShell from "@/app/components/practice/practice-shell";
import { WaitlistView } from "@/app/components/practice/schedule-views";
import { LoadFailed, PageSkeleton, resolvePractice } from "@/app/components/practice/practice-gate";
import { logError } from "@/app/lib/log";
import { indiaDate } from "@/app/lib/format";
import { listClinicians } from "@/app/lib/server/practice-data";
import { bookableClinicians, clientOptions, listWaitlist } from "@/app/lib/server/schedule-data";
import { TENANCY_ENABLED } from "@/app/lib/server/tenancy";

export const metadata = { title: "Waitlist" };

export default function WaitlistPage() {
  if (!TENANCY_ENABLED) return <DemoOnly what="The waitlist" />;
  return (
    <PracticeShell active="schedule">
      <Suspense fallback={<PageSkeleton />}>
        <Waitlist />
      </Suspense>
    </PracticeShell>
  );
}

async function Waitlist() {
  const gate = await resolvePractice("/calendar/waitlist");
  if ("fallback" in gate) return gate.fallback;
  const { practice } = gate;
  const loaded = await Promise.all([listWaitlist(practice), clientOptions(practice), listClinicians(practice.tenantId)]).catch((error) => {
    unstable_rethrow(error);
    logError("waitlist.load_failed", error, { tenant_id: practice.tenantId });
    return null;
  });
  if (!loaded) return <LoadFailed what="the waitlist" />;
  const [entries, clients, clinicians] = loaded;
  return <WaitlistView entries={entries} clients={clients} clinicians={clinicians} bookable={bookableClinicians(practice, clinicians)} today={indiaDate(new Date())} />;
}
