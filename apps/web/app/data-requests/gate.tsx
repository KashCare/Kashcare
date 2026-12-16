import { headers } from "next/headers";
import { Card, EmptyState } from "../components/ui";
import WorkspaceShell from "../components/workspace/workspace-shell";

/** Shown in demo mode (no practice database). */
export function DemoOnly() {
  return (
    <WorkspaceShell active="privacy">
      <div className="ka-container">
        <Card>
          <EmptyState
            icon="shield"
            title="Privacy and data requests need the practice database"
            description="You're using the demo workspace, which keeps sample data in this browser only. With the KashCare database connected, you can log clients' data requests, export their data and set your privacy notice here."
          />
        </Card>
      </div>
    </WorkspaceShell>
  );
}

/** The public origin for links (from the request, or the configured site URL). */
export async function siteOrigin() {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}
