import pg from "pg";

import type { Connection, Connector } from "./database.js";

/** Production connector: a node-postgres pool. */
export function pgConnector(options: { connectionString: string; max: number }): Connector {
  const pool = new pg.Pool({
    connectionString: options.connectionString,
    max: options.max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    application_name: "kashcare-api",
  });
  // An idle client can error (for example when the server restarts). Log the
  // code only; the pool replaces the client.
  pool.on("error", (error: Error & { code?: string }) => {
    console.error(JSON.stringify({ level: "error", msg: "db.idle_client_error", code: error.code ?? "unknown" }));
  });
  return {
    async connect(): Promise<Connection> {
      const client = await pool.connect();
      return {
        query: async (text, params) => {
          const result = await client.query(text, params as unknown[] | undefined);
          return { rows: result.rows };
        },
        release: (broken) => client.release(broken ? true : undefined),
      };
    },
    end: () => pool.end(),
  };
}
