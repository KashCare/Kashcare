import { Suspense } from "react";
import ClientsView from "./clients-view";

export default function ClientsPage() {
  return (
    <Suspense fallback={null}>
      <ClientsView />
    </Suspense>
  );
}
