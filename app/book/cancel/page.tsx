import { Suspense } from "react";
import { CancelForm } from "@/app/components/booking/booking-form";
import { BookingShell } from "@/app/components/booking/booking-views";
import { textFor, type BookSearchParams } from "../book-params";

export const metadata = { title: "Cancel a booking request" };

export default function CancelBookingPage({ searchParams }: { searchParams: BookSearchParams }) {
  return (
    <Suspense fallback={<div className="kb-page" aria-busy="true" />}>
      <CancelBooking searchParams={searchParams} />
    </Suspense>
  );
}

async function CancelBooking({ searchParams }: { searchParams: BookSearchParams }) {
  const t = textFor(await searchParams);
  return (
    <BookingShell t={t}>
      <h1 className="kb-title">{t.cancelTitle}</h1>
      <CancelForm t={t} />
    </BookingShell>
  );
}
