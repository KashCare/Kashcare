import { Card, EmptyState } from "../components/ui";
import WorkspaceShell from "../components/workspace/workspace-shell";

/** Shown on the scheduling sub-pages in demo mode (no practice database). */
export function DemoOnly({ what }: { what: string }) {
  return (
    <WorkspaceShell active="schedule">
      <div className="ka-container">
        <Card>
          <EmptyState
            icon="calendar"
            title={`${what} needs the practice database`}
            description="You're using the demo workspace, which keeps sample data in this browser only. The demo calendar is on the Schedule page."
          />
        </Card>
      </div>
    </WorkspaceShell>
  );
}

export const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
