import { notFound } from "next/navigation";
import { Suspense } from "react";
import AssessmentForm from "../../../components/assessments/assessment-form";
import { freeScaleIds, scales, type ScaleId } from "../../../lib/assessments";

export function generateStaticParams() {
  return freeScaleIds.map((scale) => ({ scale }));
}

type Props = { params: Promise<{ scale: string }> };

async function LiveForm({ params }: Props) {
  const { scale } = await params;
  if (!(scale in scales)) notFound();
  return <AssessmentForm scaleId={scale as ScaleId} mode="live" />;
}

// Practitioner completes the assessment with the client during a session.
export default function LiveAssessmentPage({ params }: Props) {
  return (
    <Suspense fallback={<div className="ka-form" />}>
      <LiveForm params={params} />
    </Suspense>
  );
}
