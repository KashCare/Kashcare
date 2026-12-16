import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import AssessmentForm from "../../components/assessments/assessment-form";
import { freeScaleIds, scales, type ScaleId } from "../../lib/assessments";

export const metadata: Metadata = {
  title: "Your check-in",
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  return freeScaleIds.map((scale) => ({ scale }));
}

type Props = { params: Promise<{ scale: string }> };

async function ClientForm({ params }: Props) {
  const { scale } = await params;
  if (!(scale in scales)) notFound();
  return <AssessmentForm scaleId={scale as ScaleId} mode="client" />;
}

// Client-facing form opened from a link, email or WhatsApp message. No workspace chrome.
export default function ClientFormPage({ params }: Props) {
  return (
    <Suspense fallback={<div className="ka-form" />}>
      <ClientForm params={params} />
    </Suspense>
  );
}
