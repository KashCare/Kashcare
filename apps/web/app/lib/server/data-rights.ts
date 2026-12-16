import "server-only";

import type {
  ClientOption,
  DataRequest,
  DataRequestKind,
  DataRequestStatus,
  DataRequestVia,
  DataRequestsPageData,
  PracticeContext,
  PrivacySettings,
  RequesterRelation,
  RetentionHold,
} from "@/app/lib/practice-types";
import type { PrivacyContact } from "@/app/lib/privacy-notice";
import { bookingApi } from "./booking";
import { DataError, isAdmin, listClients } from "./practice-data";
import { db } from "./tenancy";

/**
 * DPDP data rights: privacy settings, the request log and retention holds.
 * Requests are read through list_data_requests, which checks the user's role
 * and records the read in the audit trail.
 */

type Result<T> = { data: T | null; error: { code?: string } | null };
function unwrap<T>(result: Result<T>): T {
  if (result.error) throw new DataError(result.error.code ?? "db_error");
  return result.data as T;
}

export async function getPrivacySettings(practice: PracticeContext): Promise<PrivacySettings> {
  const kc = await db();
  const [tenant, pages] = await Promise.all([
    kc
      .from("tenants")
      .select("slug, name, legal_name, city, grievance_officer_name, grievance_email, grievance_phone, retention_years")
      .eq("id", practice.tenantId)
      .single<Record<string, unknown>>(),
    kc.from("booking_pages").select("id").eq("tenant_id", practice.tenantId).eq("enabled", true).limit(1),
  ]);
  const t = unwrap(tenant);
  return {
    practiceSlug: t.slug as string,
    practiceName: t.name as string,
    legalName: (t.legal_name as string) ?? null,
    city: (t.city as string) ?? null,
    officer: (t.grievance_officer_name as string) ?? null,
    email: (t.grievance_email as string) ?? null,
    phone: (t.grievance_phone as string) ?? null,
    retentionYears: Number(t.retention_years ?? 3),
    bookingLive: (unwrap(pages) ?? []).length > 0,
  };
}

export { contactFromSettings } from "@/app/lib/privacy-contact";

function mapRequest(r: Record<string, unknown>): DataRequest {
  return {
    id: r.id as string,
    reference: r.reference as string,
    kind: r.kind as DataRequestKind,
    status: r.status as DataRequestStatus,
    clientId: (r.client_id as string) ?? null,
    clientCode: (r.client_code as string) ?? null,
    clientName: (r.client_name as string) ?? null,
    clientRestricted: Boolean(r.client_restricted),
    receivedVia: r.received_via as DataRequestVia,
    receivedOn: r.received_on as string,
    respondBy: r.respond_by as string,
    requesterName: r.requester_name as string,
    requesterRelation: r.requester_relation as RequesterRelation,
    contact: (r.contact as string) ?? null,
    summary: r.summary as string,
    outcome: (r.outcome as string) ?? null,
    closedAt: (r.closed_at as string) ?? null,
    closedByName: (r.closed_by_name as string) ?? null,
    recordedByName: (r.recorded_by_name as string) ?? null,
    createdAt: r.created_at as string,
  };
}

export async function listDataRequests(practice: PracticeContext, filter: "open" | "closed" | "all", clientId: string | null): Promise<DataRequest[]> {
  const rows = unwrap(
    await (await db()).rpc("list_data_requests", {
      p_tenant: practice.tenantId,
      p_status: filter === "all" ? null : filter,
      p_client: clientId,
    })
  ) as Record<string, unknown>[] | null;
  return (rows ?? []).map(mapRequest);
}

export async function listRetentionHolds(practice: PracticeContext): Promise<RetentionHold[]> {
  const rows = unwrap(await (await db()).rpc("list_retention_holds", { p_tenant: practice.tenantId })) as Record<string, unknown>[] | null;
  return (rows ?? []).map((r) => ({
    clientId: r.client_id as string,
    clientCode: r.client_code as string,
    erasureRequestedAt: r.erasure_requested_at as string,
    retainUntil: r.retain_until as string,
    due: Boolean(r.due),
  }));
}

export async function getDataRequestsPage(
  practice: PracticeContext,
  options: { filter: "open" | "closed" | "all"; clientId: string | null }
): Promise<DataRequestsPageData> {
  const admin = isAdmin(practice);
  const [requests, holds, clients, settings] = await Promise.all([
    listDataRequests(practice, options.filter, options.clientId),
    admin ? listRetentionHolds(practice) : Promise.resolve(null),
    listClients(practice, {}),
    getPrivacySettings(practice),
  ]);
  const options_: ClientOption[] = clients.map((c) => ({ id: c.id, name: c.name, code: c.code, clinicianId: c.clinicianId, phone: c.phone }));
  const client = options.clientId ? clients.find((c) => c.id === options.clientId) : null;
  return {
    practice,
    requests,
    holds,
    clients: options_,
    filter: options.filter,
    client: client ? { id: client.id, code: client.code } : null,
    canAdmin: admin,
    missingContact: !settings.officer || !(settings.email || settings.phone),
  };
}

/** The public privacy contact for a practice with a live booking page, else null. */
export async function getPublicPrivacy(practiceSlug: string): Promise<PrivacyContact & { slug: string } | null> {
  const { data, error } = await (await bookingApi()).rpc("privacy", { p_practice: practiceSlug });
  if (error) throw error;
  if (!data) return null;
  const d = data as Record<string, unknown>;
  return {
    slug: d.slug as string,
    name: d.name as string,
    legalName: (d.legal_name as string) ?? null,
    city: (d.city as string) ?? null,
    officer: (d.officer as string) ?? null,
    email: (d.email as string) ?? null,
    phone: (d.phone as string) ?? null,
    retentionYears: Number(d.retention_years ?? 3),
  };
}
