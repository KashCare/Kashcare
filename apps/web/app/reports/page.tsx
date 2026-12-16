import { Suspense } from "react";
import ReportBuilder from "./report-builder";

export default function ReportsPage() {
  return (
    <Suspense fallback={null}>
      <ReportBuilder />
    </Suspense>
  );
}
