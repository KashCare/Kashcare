import type { AuditAction, AuditFilters } from "./practice-types";

/** Audit filters from a URL query, validated (shared by the page and the CSV export). */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ACTIONS: AuditAction[] = ["create", "read", "update", "delete", "export", "login", "sign", "revoke", "transfer"];
const ENTITY = /^[a-z_]{2,40}$/;

type Query = Record<string, string | string[] | undefined> | URLSearchParams;

export function readAuditFilters(query: Query): AuditFilters {
  const get = (key: string) => {
    const value = query instanceof URLSearchParams ? query.get(key) : query[key];
    return (Array.isArray(value) ? value[0] : value) ?? "";
  };
  const action = get("action") as AuditAction;
  const before = Number(get("before"));
  return {
    from: DATE.test(get("from")) ? get("from") : "",
    to: DATE.test(get("to")) ? get("to") : "",
    actor: UUID.test(get("actor")) ? get("actor") : "",
    action: ACTIONS.includes(action) ? action : "",
    entity: ENTITY.test(get("entity")) ? get("entity") : "",
    client: UUID.test(get("client")) ? get("client") : "",
    before: Number.isSafeInteger(before) && before > 0 ? before : null,
  };
}

export function auditQuery(filters: AuditFilters, overrides: Partial<AuditFilters> = {}) {
  const merged = { ...filters, ...overrides };
  const params = new URLSearchParams();
  for (const key of ["from", "to", "actor", "action", "entity", "client"] as const) if (merged[key]) params.set(key, merged[key]);
  if (merged.before) params.set("before", String(merged.before));
  return params.toString();
}
