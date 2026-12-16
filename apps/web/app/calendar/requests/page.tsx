import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { DemoOnly } from "../schedule-gate";
import PracticeShell from "@/app/components/practice/practice-shell";
import { BookingRequestsView } from "@/app/components/practice/schedule-views";
import { LoadFailed, PageSkeleton, resolvePractice } from "@/app/components/practice/practice-gate";
import { logError } from "@/app/lib/log";
import { clientOptions, listBookingRequests } from "@/app/lib/server/schedule-data";
import { TENANCY_ENABLED } from "@/app/lib/server/tenancy";

export const metadata = { title: "Booking requests" };

export default function RequestsPage() {
  if (!TENANCY_ENABLED) return <DemoOnly what="Online booking" />;
  return (
    <PracticeShell active="schedule">
      <Suspense fallback={<PageSkeleton />}>
        <Requests />
      </Suspense>
    </PracticeShell>
  );
}

async function Requests() {
  const gate = await resolvePractice("/calendar/requests");
  if ("fallback" in gate) return gate.fallback;
  const { practice } = gate;
  const loaded = await Promise.all([listBookingRequests(practice, new Date().toISOString()), clientOptions(practice)]).catch((error) => {
    unstable_rethrow(error);
    logError("booking.requests_load_failed", error, { tenant_id: practice.tenantId });
    return null;
  });
  if (!loaded) return <LoadFailed what="booking requests" />;
  const [{ pending, recent }, clients] = loaded;
  return <BookingRequestsView pending={pending} recent={recent} clients={clients} />;
}
