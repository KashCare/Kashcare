/**
 * Writes openapi.json without a database or Supabase project, so the
 * contract can be reviewed and checked in CI.
 */
import { writeFileSync } from "node:fs";

import { createApp, openApiDocument } from "./app.js";
import { TokenVerifier } from "./auth/token-verifier.js";
import { Database } from "./db/database.js";

const offline = {
  connect: () => Promise.reject(new Error("offline")),
  end: () => Promise.resolve(),
};

const app = await createApp({
  config: {
    nodeEnv: "development",
    port: 0,
    databaseUrl: "postgres://offline",
    dbPoolMax: 1,
    supabaseUrl: "https://example.supabase.co",
    appOrigins: [],
    docs: false,
    trustProxy: false,
    paymentGateway: "mock",
    gatewaySecret: null,
    messaging: "off",
    reminderIntervalSeconds: 0,
  },
  database: new Database(offline),
  verifier: new TokenVerifier(() => Promise.reject(new Error("offline")), "offline"),
  logger: false,
});
await app.init();
const out = new URL("../openapi.json", import.meta.url);
writeFileSync(out, `${JSON.stringify(openApiDocument(app), null, 2)}\n`);
await app.close();
console.log(`Wrote ${out.pathname}`);
