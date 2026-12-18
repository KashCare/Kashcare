/**
 * Database access for the API.
 *
 * Every user request runs inside one transaction that first switches to the
 * `authenticated` role and sets the caller's verified JWT claims, exactly as
 * Supabase's own REST layer does. Row-level security and the `kashcare.*`
 * functions therefore see the real user and apply the same rules they apply
 * to the web app. There is no code path that queries practice data as
 * anyone else.
 *
 * Public requests (a client opening an assessment link) run as `anon`,
 * which can call only the `kashcare_links` and `kashcare_pay` functions.
 *
 * Payment gateway callbacks run as `kashcare_payment_gateway`, which can call
 * only the `kashcare_gateway` functions, and only after the API has checked
 * the gateway's signature.
 *
 * The reminder job runs as `kashcare_messenger`, which can call only the
 * `kashcare_messaging` functions: queue the reminders now due and record
 * whether each was sent.
 *
 * The connection role itself should have no table privileges (see the
 * `kashcare_api` role migration), so a query that somehow skipped the role
 * switch would fail rather than read data.
 */

export type SqlResult<R> = { rows: R[] };

export interface SqlClient {
  query<R = Record<string, unknown>>(text: string, params?: unknown[]): Promise<SqlResult<R>>;
}

export interface Connection extends SqlClient {
  /** Return the connection to the pool. Pass `broken` when it must not be reused. */
  release(broken?: boolean): void;
}

export interface Connector {
  connect(): Promise<Connection>;
  end(): Promise<void>;
}

/** The signed-in user, as proven by a verified access token. */
export type Identity = {
  userId: string;
  email: string | null;
  aal: "aal1" | "aal2";
  sessionId: string | null;
};

export type ConnectionRole = { name: string; superuser: boolean; bypassRls: boolean };

/** Postgres statement timeout for user requests. */
const STATEMENT_TIMEOUT = "15s";

export function claimsFor(identity: Identity) {
  return {
    sub: identity.userId,
    email: identity.email ?? undefined,
    role: "authenticated",
    aud: "authenticated",
    aal: identity.aal,
    session_id: identity.sessionId ?? undefined,
  };
}

export class Database {
  constructor(private readonly connector: Connector) {}

  /** Run `work` in one transaction as `identity`, under row-level security. */
  asUser<T>(identity: Identity, work: (sql: SqlClient) => Promise<T>): Promise<T> {
    return this.inTransaction("authenticated", claimsFor(identity), work);
  }

  /** Run `work` in one transaction as `anon`: for public requests with no signed-in user. */
  asAnon<T>(work: (sql: SqlClient) => Promise<T>): Promise<T> {
    return this.inTransaction("anon", { role: "anon" }, work);
  }

  /**
   * Run `work` as the payment gateway: only for a callback whose signature
   * has been checked. Can call the kashcare_gateway functions and nothing else.
   */
  asGateway<T>(work: (sql: SqlClient) => Promise<T>): Promise<T> {
    return this.inTransaction("kashcare_payment_gateway", { role: "kashcare_payment_gateway" }, work);
  }

  /** Run `work` as the reminder job. Can call the kashcare_messaging functions and nothing else. */
  asMessenger<T>(work: (sql: SqlClient) => Promise<T>): Promise<T> {
    return this.inTransaction("kashcare_messenger", { role: "kashcare_messenger" }, work);
  }

  private async inTransaction<T>(role: "authenticated" | "anon" | "kashcare_payment_gateway" | "kashcare_messenger", claims: object, work: (sql: SqlClient) => Promise<T>): Promise<T> {
    const connection = await this.connector.connect();
    const sql: SqlClient = { query: (text, params) => connection.query(text, params) };
    try {
      await connection.query("begin");
      await connection.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
      await connection.query(`set local role ${role}`);
      await connection.query(`set local statement_timeout = '${STATEMENT_TIMEOUT}'`);
      const result = await work(sql);
      await connection.query("commit");
      connection.release();
      return result;
    } catch (error) {
      const rolledBack = await connection.query("rollback").then(
        () => true,
        () => false
      );
      connection.release(!rolledBack);
      throw error;
    }
  }

  /** Readiness probe: can we reach the database at all? Reads no data. */
  async ping(): Promise<void> {
    const connection = await this.connector.connect();
    try {
      await connection.query("select 1");
      connection.release();
    } catch (error) {
      connection.release(true);
      throw error;
    }
  }

  /** The role the API connects as, so startup can refuse an over-privileged one. */
  async connectionRole(): Promise<ConnectionRole> {
    const connection = await this.connector.connect();
    try {
      const { rows } = await connection.query<{ name: string; superuser: boolean; bypass_rls: boolean }>(
        "select rolname as name, rolsuper as superuser, rolbypassrls as bypass_rls from pg_roles where rolname = current_user"
      );
      connection.release();
      const row = rows[0];
      return { name: row.name, superuser: row.superuser, bypassRls: row.bypass_rls };
    } catch (error) {
      connection.release(true);
      throw error;
    }
  }

  end(): Promise<void> {
    return this.connector.end();
  }
}
