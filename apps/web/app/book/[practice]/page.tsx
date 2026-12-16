import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { BookingUnavailable, PracticeBookingView } from "@/app/components/booking/booking-views";
import { logError } from "@/app/lib/log";
import { getPublicBookingPage } from "@/app/lib/server/booking";
import { TENANCY_ENABLED } from "@/app/lib/server/tenancy";
import { SLUG, textFor, type BookSearchParams } from "../book-params";

export const metadata = { title: "Book a session" };

type Params = Promise<{ practice: string }>;

export default function PracticeBookingPage({ params, searchParams }: { params: Params; searchParams: BookSearchParams }) {
  return (
    <Suspense fallback={<div className="kb-page" aria-busy="true" />}>
      <PracticeBooking params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function PracticeBooking({ params, searchParams }: { params: Params; searchParams: BookSearchParams }) {
  const [{ practice }, query] = await Promise.all([params, searchParams]);
  const t = textFor(query);
  if (!TENANCY_ENABLED || !SLUG.test(practice)) return <BookingUnavailable t={t} />;
  const page = await getPublicBookingPage(practice).catch((error) => {
    unstable_rethrow(error);
    logError("booking.page_failed", error);
    return null;
  });
  if (!page) return <BookingUnavailable t={t} />;
  return <PracticeBookingView t={t} page={page} />;
}
