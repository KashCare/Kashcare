/**
 * The role the API connects as (kashcare_api) holds no privileges itself.
 * It can only act by switching to `authenticated` for a signed-in request,
 * where RLS applies, or to `anon` for a public one (assessment links), where
 * only the kashcare_links functions can be called.
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildWorld, type World } from "./fixtures";
import { errorOf } from "./harness";

let world: World;
let db: PGlite;

beforeAll(async () => {
  world = await buildWorld();
  db = world.db;
});
afterAll(async () => db.close());


describe("kashcare_api connection role", () => {
  it("can log in but is not privileged", async () => {
    const { rows } = await db.query<Record<string, boolean>>(
      `select rolcanlogin, rolsuper, rolbypassrls, rolinherit, rolcreaterole, rolcreatedb, rolreplication
         from pg_roles where rolname = 'kashcare_api'`
    );
    expect(rows).toEqual([
      {
        rolcanlogin: true,
        rolsuper: false,
        rolbypassrls: false,
        rolinherit: false,
        rolcreaterole: false,
        rolcreatedb: false,
        rolreplication: false,
      },
    ]);
  });

  it("may switch to authenticated or anon, and to nothing more powerful", async () => {
    const { rows } = await db.query<Record<string, boolean>>(
      `select pg_has_role('kashcare_api', 'authenticated', 'MEMBER') as authenticated,
              pg_has_role('kashcare_api', 'service_role', 'MEMBER') as service_role,
              pg_has_role('kashcare_api', 'anon', 'MEMBER') as anon,
              pg_has_role('kashcare_api', 'authenticated', 'USAGE') as inherits`
    );
    // anon (less than authenticated) is for public requests: the assessment links clients open.
    expect(rows[0]).toEqual({ authenticated: true, service_role: false, anon: true, inherits: false });
  });

  it("reads nothing without switching role", async () => {
    const asApiRole = (sql: string, params: unknown[] = []) =>
      errorOf(
        db.transaction(async (tx) => {
          await tx.exec("set local role kashcare_api");
          await tx.query(sql, params);
        })
      );
    expect(await asApiRole("select id from kashcare.clients")).toMatch(/permission denied/);
    expect(await asApiRole("select id from kashcare.audit_events")).toMatch(/permission denied/);
    expect(await asApiRole("select * from kashcare.list_clients($1)", [world.tenants.A])).toMatch(/permission denied/);
  });

  it("after switching to authenticated, sees only the caller's practice", async () => {
    const rows = await db.transaction(async (tx) => {
      await tx.exec("set local role kashcare_api");
      await tx.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: world.users.ownerB.id, role: "authenticated", aal: "aal1" }),
      ]);
      await tx.exec("set local role authenticated");
      return (await tx.query<{ tenant_id: string }>("select tenant_id from kashcare.clients")).rows;
    });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.tenant_id === world.tenants.B)).toBe(true);
  });
});

