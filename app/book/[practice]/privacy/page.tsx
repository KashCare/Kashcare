import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { BookingUnavailable, PrivacyNoticeView } from "@/app/components/booking/booking-views";
import { logError } from "@/app/lib/log";
import { getPublicPrivacy } from "@/app/lib/server/data-rights";
import { TENANCY_ENABLED } from "@/app/lib/server/tenancy";
import { first, SLUG, textFor, type BookSearchParams } from "../../book-params";

export const metadata = { title: "Privacy notice" };

type Params = Promise<{ practice: string }>;

export default function PrivacyNoticePage({ params, searchParams }: { params: Params; searchParams: BookSearchParams }) {
  return (
    <Suspense fallback={<div className="kb-page" aria-busy="true" />}>
      <Notice params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Notice({ params, searchParams }: { params: Params; searchParams: BookSearchParams }) {
  const [{ practice }, query] = await Promise.all([params, searchParams]);
  const t = textFor(query);
  if (!TENANCY_ENABLED || !SLUG.test(practice)) return <BookingUnavailable t={t} />;
  const contact = await getPublicPrivacy(practice).catch((error) => {
    unstable_rethrow(error);
    logError("booking.privacy_failed", error);
    return null;
  });
  if (!contact) return <BookingUnavailable t={t} />;
  return <PrivacyNoticeView t={t} contact={contact} slug={contact.slug} language={first(query.lang) === "hi" ? "hi" : "en"} />;
}
