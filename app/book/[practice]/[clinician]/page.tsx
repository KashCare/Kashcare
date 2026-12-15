import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { BookingUnavailable, ClinicianBookingView } from "@/app/components/booking/booking-views";
import { indiaDate } from "@/app/lib/format";
import { logError } from "@/app/lib/log";
import { readDate } from "@/app/lib/schedule";
import { getPublicBookingPage, getPublicSlots } from "@/app/lib/server/booking";
import { TENANCY_ENABLED } from "@/app/lib/server/tenancy";
import { first, SLUG, textFor, type BookSearchParams } from "../../book-params";

export const metadata = { title: "Book a session" };

type Params = Promise<{ practice: string; clinician: string }>;

export default function ClinicianBookingPage({ params, searchParams }: { params: Params; searchParams: BookSearchParams }) {
  return (
    <Suspense fallback={<div className="kb-page" aria-busy="true" />}>
      <ClinicianBooking params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function ClinicianBooking({ params, searchParams }: { params: Params; searchParams: BookSearchParams }) {
  const [{ practice, clinician }, query] = await Promise.all([params, searchParams]);
  const t = textFor(query);
  if (!TENANCY_ENABLED || !SLUG.test(practice) || !SLUG.test(clinician)) return <BookingUnavailable t={t} />;

  const today = indiaDate(new Date());
  const requested = readDate(first(query.from), today);
  const from = requested < today ? today : requested;
  const loaded = await Promise.all([getPublicBookingPage(practice, clinician), getPublicSlots(practice, clinician, from, 7)]).catch((error) => {
    unstable_rethrow(error);
    logError("booking.slots_failed", error);
    return null;
  });
  const page = loaded?.[0];
  const person = page?.clinicians.find((c) => c.slug === clinician);
  if (!loaded || !page || !person) return <BookingUnavailable t={t} />;
  const slots = loaded[1];
  const wanted = first(query.slot);
  const selected = wanted ? (slots.find((s) => s.startsAt === new Date(wanted).toISOString()) ?? null) : null;
  return <ClinicianBookingView t={t} page={page} clinician={person} slots={slots} from={from} today={today} selected={selected} />;
}
