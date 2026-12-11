/**
 * In-memory Postgres (PGlite) with the real KashCare migrations applied.
 *
 * Nothing here touches a live database. Queries run as Supabase would run
 * them: `authenticated` / `service_role` / `anon` roles, with the signed-in
 * user's JWT claims in `request.jwt.claims`.
 */
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const migrationsDir = join(root, "supabase", "migrations");

export type TestUser = { id: string; email: string; aal?: "aal1" | "aal2" };
export type Tx = Transaction;

export function migrationFiles(): string[] {
  return readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort()
    .map((file) => join(migrationsDir, file));
}

export async function createDb(options: { runMigrationsTwice?: boolean } = {}) {
  const db = new PGlite();
  await db.exec(readFileSync(join(here, "supabase-stub.sql"), "utf8"));
  const runs = options.runMigrationsTwice ? 2 : 1;
  for (let i = 0; i < runs; i += 1) {
    for (const file of migrationFiles()) {
      try {
        await db.exec(readFileSync(file, "utf8"));
      } catch (error) {
        throw new Error(`Migration failed (${file}, run ${i + 1}): ${(error as Error).message}`);
      }
    }
  }
  return db;
}

export async function createUser(db: PGlite, label: string): Promise<TestUser> {
  const user = { id: randomUUID(), email: `${label}.${randomUUID().slice(0, 8)}@example.test` };
  await db.query("insert into auth.users (id, email) values ($1, $2)", [user.id, user.email]);
  return user;
}

/** Run `fn` in one transaction as a signed-in user (role `authenticated`). */
export async function asUser<T>(db: PGlite, user: TestUser, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: user.id, email: user.email, role: "authenticated", aal: user.aal ?? "aal1" }),
    ]);
    await tx.exec("set local role authenticated");
    return fn(tx);
  });
}

export async function asService<T>(db: PGlite, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "service_role" })]);
    await tx.exec("set local role service_role");
    return fn(tx);
  });
}

export async function asAnon<T>(db: PGlite, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "anon" })]);
    await tx.exec("set local role anon");
    return fn(tx);
  });
}

/** Rows returned by a query run as `user`. */
export async function rowsAs<R = Record<string, unknown>>(
  db: PGlite,
  user: TestUser,
  sql: string,
  params: unknown[] = []
): Promise<R[]> {
  return asUser(db, user, async (tx) => (await tx.query<R>(sql, params)).rows);
}

/** Resolves to the error message if the operation fails, or null if it succeeds. */
export async function errorOf(operation: Promise<unknown>): Promise<string | null> {
  try {
    await operation;
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

/** Number of rows changed by an UPDATE run as `user` (0 when RLS hides them). */
export async function affectedAs(db: PGlite, user: TestUser, sql: string, params: unknown[] = []) {
  return asUser(db, user, async (tx) => (await tx.query(sql, params)).affectedRows ?? 0);
}
