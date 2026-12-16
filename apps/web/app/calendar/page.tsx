import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import DemoCalendar from "./demo-calendar";
import { first, UUID } from "./schedule-gate";
import PracticeShell from "../components/practice/practice-shell";
import CalendarView from "../components/practice/calendar-view";
import { LoadFailed, PageSkeleton, resolvePractice } from "../components/practice/practice-gate";
import { logError } from "@/app/lib/log";
import { indiaDate } from "@/app/lib/format";
import { readDate } from "@/app/lib/schedule";
import type { CalendarView as View } from "@/app/lib/practice-types";
import { getCalendarPage } from "@/app/lib/server/schedule-data";
import { TENANCY_ENABLED } from "@/app/lib/server/tenancy";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function CalendarPage({ searchParams }: { searchParams: SearchParams }) {
  if (!TENANCY_ENABLED) {
    return (
      <Suspense fallback={null}>
        <DemoCalendar />
      </Suspense>
    );
  }
  return (
    <PracticeShell active="schedule">
      <Suspense fallback={<PageSkeleton />}>
        <Calendar searchParams={searchParams} />
      </Suspense>
    </PracticeShell>
  );
}

async function Calendar({ searchParams }: { searchParams: SearchParams }) {
  const gate = await resolvePractice("/calendar");
  if ("fallback" in gate) return gate.fallback;
  const { practice } = gate;
  const params = await searchParams;
  const now = new Date();
  const today = indiaDate(now);
  const viewParam = first(params.view);
  const view: View = viewParam === "day" || viewParam === "team" ? viewParam : "week";
  const clinician = first(params.clinician);

  const data = await getCalendarPage(practice, {
    view,
    date: readDate(first(params.date), today),
    clinician: UUID.test(clinician) ? clinician : "",
    today,
    now: now.toISOString(),
  }).catch((error) => {
    unstable_rethrow(error);
    logError("calendar.load_failed", error, { tenant_id: practice.tenantId });
    return null;
  });
  return data ? <CalendarView data={data} now={now.toISOString()} /> : <LoadFailed what="the calendar" />;
}
