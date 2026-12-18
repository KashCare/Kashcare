import { createApp } from "./app.js";
import { TokenVerifier } from "./auth/token-verifier.js";
import { log } from "./common/log.js";
import { loadConfig } from "./config.js";
import { Database } from "./db/database.js";
import { pgConnector } from "./db/pg-connector.js";
import type { Messaging } from "./messaging/sender.js";
import { MESSAGING } from "./tokens.js";

async function main() {
  const config = loadConfig();
  const database = new Database(pgConnector({ connectionString: config.databaseUrl, max: config.dbPoolMax }));

  // The connection role must not bypass row-level security. In production a
  // superuser or BYPASSRLS role is refused outright.
  const role = await database.connectionRole().catch((error: { code?: string }) => {
    log.warn("db.role_check_failed", { code: error.code ?? "unknown" });
    return null;
  });
  if (role && (role.superuser || role.bypassRls)) {
    const msg = `Database role "${role.name}" can bypass row-level security. Connect as the kashcare_api role.`;
    if (config.nodeEnv === "production") throw new Error(msg);
    log.warn("db.privileged_connection_role", { role: role.name });
  }

  const app = await createApp({ config, database, verifier: TokenVerifier.forSupabase(config.supabaseUrl) });
  app.enableShutdownHooks();
  await app.listen(config.port);
  log.info("api.started", { port: config.port, docs: config.docs, messaging: config.messaging });

  // Appointment reminders: this process looks for due ones every so often.
  // Several processes can run it at once; each reminder still goes once.
  const reminders = app.get<Messaging>(MESSAGING).reminders;
  reminders?.start(config.reminderIntervalSeconds);

  const stop = () => void (reminders?.stop() ?? Promise.resolve()).finally(() => database.end());
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}

main().catch((error: Error) => {
  console.error(JSON.stringify({ level: "error", msg: "api.start_failed", error: error.name, detail: error.message }));
  process.exit(1);
});
