import type { Metadata } from "next";
import { Suspense } from "react";
import SessionsView from "./sessions-view";

export const metadata: Metadata = {
  title: "Sessions & notes",
  description: "Session history and SOAP therapy notes.",
};

export default function SessionsPage() {
  return (
    <Suspense fallback={null}>
      <SessionsView />
    </Suspense>
  );
}
