import { describe, expect, it } from "vitest";
import { createDb } from "./harness";

describe("migrations", () => {
  it("apply cleanly and can be re-run (idempotent)", async () => {
    const db = await createDb({ runMigrationsTwice: true });
    const { rows } = await db.query<{ n: number }>(
      "select count(*)::int as n from kashcare.assessments where tenant_id is null"
    );
    expect(rows[0].n).toBe(2);
  });

  it("enables and forces RLS on every table", async () => {
    const db = await createDb();
    const { rows } = await db.query<{ table: string; enabled: boolean; forced: boolean }>(`
      select n.nspname || '.' || c.relname as table, c.relrowsecurity as enabled, c.relforcerowsecurity as forced
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('kashcare', 'kashcare_private') and c.relkind = 'r'
      order by 1`);
    expect(rows.length).toBeGreaterThanOrEqual(25);
    expect(rows.filter((r) => !r.enabled || !r.forced)).toEqual([]);
  });

  it("grants nothing to anon and no DELETE or TRUNCATE to authenticated", async () => {
    const db = await createDb();
    const { rows } = await db.query<{ grantee: string; table_name: string; privilege_type: string }>(`
      select grantee, table_schema || '.' || table_name as table_name, privilege_type
      from information_schema.role_table_grants
      where table_schema in ('kashcare', 'kashcare_private')
        and (grantee = 'anon' or (grantee = 'authenticated' and privilege_type in ('DELETE', 'TRUNCATE')))`);
    expect(rows).toEqual([]);
  });

  it("exposes no function in the API schema to anon", async () => {
    const db = await createDb();
    const { rows } = await db.query<{ fn: string }>(`
      select p.proname as fn
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'kashcare' and has_function_privilege('anon', p.oid, 'execute')`);
    expect(rows).toEqual([]);
  });
});
