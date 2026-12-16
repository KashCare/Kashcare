import { logError, logEvent } from "@/app/lib/log";
import { getPractice, indiaToday, isClinician, isFrontOffice } from "@/app/lib/server/practice-data";
import { db, TENANCY_ENABLED } from "@/app/lib/server/tenancy";
import { exportReasonSchema } from "@/app/lib/validation/data-rights";

/**
 * A client's data as a JSON download, for an access request (DPDP). POST
 * only, from the client page's form, so the reason never sits in a URL. The
 * database checks access, leaves out clinical records unless the user is on
 * the client's care team, and records the export with its reason.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return origin !== null && origin === new URL(request.url).origin;
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!TENANCY_ENABLED) return new Response("Not found", { status: 404 });
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const { id } = await params;
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });

  const practice = await getPractice().catch(() => null);
  if (!practice) return new Response("Please sign in.", { status: 401 });
  if (!isFrontOffice(practice) && !isClinician(practice)) return new Response("You don't have permission to do that.", { status: 403 });

  const form = await request.formData().catch(() => null);
  const reason = exportReasonSchema.safeParse(form?.get("reason") ?? "");
  if (!reason.success) return new Response(reason.error.issues[0].message, { status: 400 });

  const { data, error } = await (await db()).rpc("export_client_data", { p_client: id, p_reason: reason.data });
  if (error || !data) {
    if (error && !/not_found/.test(error.message ?? "")) logError("clients.export_failed", error, { client_id: id });
    return new Response("That client isn't available to you.", { status: 404 });
  }
  const code = String((data as { client?: { client_code?: string } }).client?.client_code ?? "client").replace(/[^A-Za-z0-9-]/g, "");
  logEvent("clients.exported", { client_id: id, tenant_id: practice.tenantId });
  return new Response(JSON.stringify(data, null, 2) + "\n", {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="kashcare-${code}-${indiaToday()}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
