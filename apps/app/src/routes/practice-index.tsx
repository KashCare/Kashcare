import { Navigate } from "react-router";

/** A practice opens on its client list (the only practice page so far). */
export function PracticeIndex() {
  return <Navigate to="clients" replace />;
}
