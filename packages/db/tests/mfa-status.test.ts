import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildWorld, type World } from "./fixtures";
import { asAnon, errorOf, rowsAs } from "./harness";

let world: World;
let db: PGlite;

beforeAll(async () => {
  world = await buildWorld();
  db = world.db;
  await db.query("insert into auth.mfa_factors (user_id, status) values ($1, 'verified')", [world.users.ownerB.id]);
  await db.query("insert into auth.mfa_factors (user_id, status) values ($1, 'unverified')", [world.users.desk.id]);
});
afterAll(async () => db.close());

const required = async (user: World["users"]["ownerA"]) =>
  (await rowsAs<{ required: boolean }>(db, user, "select kashcare.mfa_required() as required"))[0].required;

describe("kashcare.mfa_required()", () => {
  it("is false for someone without a verified factor", async () => {
    expect(await required(world.users.ownerA)).toBe(false);
    expect(await required(world.users.desk)).toBe(false); // unverified factor only
  });

  it("is true at aal1 with a verified factor, and false once at aal2", async () => {
    expect(await required(world.users.ownerB)).toBe(true);
    expect(await required({ ...world.users.ownerB, aal: "aal2" })).toBe(false);
  });

  it("matches what RLS does: practices are hidden until the second step", async () => {
    const hidden = await rowsAs(db, world.users.ownerB, "select id from kashcare.tenants");
    const shown = await rowsAs(db, { ...world.users.ownerB, aal: "aal2" }, "select id from kashcare.tenants");
    expect(hidden).toEqual([]);
    expect(shown).toEqual([{ id: world.tenants.B }]);
  });

  it("can't be called anonymously", async () => {
    expect(await errorOf(asAnon(db, (tx) => tx.query("select kashcare.mfa_required()")))).toMatch(/permission denied/);
  });
});
