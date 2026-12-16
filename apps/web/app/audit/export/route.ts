import { readAuditFilters } from "@/app/lib/audit-filters";
import { csvRow } from "@/app/lib/csv";
import { logError, logEvent } from "@/app/lib/log";
import { AUDIT_ACTION_LABELS, AUDIT_ENTITY_LABELS } from "@/app/lib/practice-types";
import { getPractice, indiaToday, isAdmin, listAuditEvents } from "@/app/lib/server/practice-data";
import { TENANCY_ENABLED } from "@/app/lib/server/tenancy";

/**
 * CSV export of the audit log (owners and clinic admins). The export itself
 * is recorded as an `export` event by the database.
 */

const MAX_ROWS = 10_000;

export async function GET(request: Request) {
  if (!TENANCY_ENABLED) return new Response("Not found", { status: 404 });
  const practice = await getPractice().catch(() => null);
  if (!practice) return new Response("Please sign in.", { status: 401 });
  if (!isAdmin(practice)) return new Response("Only owners and clinic admins can export the audit log.", { status: 403 });

  const filters = { ...readAuditFilters(new URL(request.url).searchParams), before: null };
  try {
    const events = await listAuditEvents(practice, filters, { limit: MAX_ROWS, exportAll: true });
    const header = ["Event ID", "Time (UTC)", "Person", "Person ID", "Roles", "Action", "Record type", "Record ID", "Client code", "Reason", "Changed fields", "IP address"];
    const lines = events.map((e) =>
      csvRow([
        e.id,
        e.occurredAt,
        e.actorName,
        e.actorId,
        e.actorRoles.join(" "),
        AUDIT_ACTION_LABELS[e.action],
        AUDIT_ENTITY_LABELS[e.entityType] ?? e.entityType,
        e.entityId,
        e.clientCode,
        e.reason,
        e.changedFields.join(" "),
        e.ip,
      ])
    );
    logEvent("audit.exported", { tenant_id: practice.tenantId, rows: events.length });
    return new Response([csvRow(header), ...lines].join("\r\n") + "\r\n", {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="kashcare-audit-${indiaToday()}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    logError("audit.export_failed", error, { tenant_id: practice.tenantId });
    return new Response("We couldn't export the audit log. Please try again.", { status: 500 });
  }
}
