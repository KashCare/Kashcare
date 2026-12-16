import { z } from "zod";

/**
 * API configuration, read once from the environment at startup. The process
 * refuses to start when something required is missing or unsafe.
 */
export type ApiConfig = {
  nodeEnv: "development" | "test" | "production";
  port: number;
  databaseUrl: string;
  dbPoolMax: number;
  supabaseUrl: string;
  /** Browser origins allowed to call the API (the therapist app). */
  appOrigins: string[];
  /** Serve Swagger UI at /docs and the OpenAPI document at /openapi.json. */
  docs: boolean;
  /** Express "trust proxy" setting, so rate limits see the real client address behind a proxy. */
  trustProxy: boolean | number;
};

const flag = z.enum(["true", "false", "1", "0"]).transform((value) => value === "true" || value === "1");

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, "must be a postgres:// connection string"),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
  SUPABASE_URL: z.url(),
  APP_ORIGINS: z.string().default("http://localhost:5180"),
  API_DOCS: flag.optional(),
  TRUST_PROXY: z
    .string()
    .regex(/^(true|false|\d+)$/)
    .optional(),
});

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  // The API runs every request as the signed-in user. It must never hold a
  // key that bypasses row-level security, so refuse to start if one is set.
  const privileged = Object.keys(env).filter((key) => /SERVICE_ROLE|SECRET_KEY/i.test(key) && env[key]);
  if (privileged.length > 0) {
    throw new ConfigError(
      `Remove ${privileged.join(", ")} from the API environment. The API never uses the service-role or secret key.`
    );
  }

  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
    throw new ConfigError(`API configuration is incomplete: ${problems}`);
  }
  const e = parsed.data;
  const appOrigins = e.APP_ORIGINS.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  for (const origin of appOrigins) {
    if (!/^https?:\/\/[^/]+$/.test(origin)) throw new ConfigError(`APP_ORIGINS: "${origin}" is not an origin (scheme and host only)`);
    if (e.NODE_ENV === "production" && !origin.startsWith("https://")) {
      throw new ConfigError(`APP_ORIGINS: "${origin}" must use https in production`);
    }
  }
  const trustProxy = e.TRUST_PROXY === undefined || e.TRUST_PROXY === "false" ? false : e.TRUST_PROXY === "true" ? true : Number(e.TRUST_PROXY);

  return {
    nodeEnv: e.NODE_ENV,
    port: e.PORT,
    databaseUrl: e.DATABASE_URL,
    dbPoolMax: e.DB_POOL_MAX,
    supabaseUrl: e.SUPABASE_URL.replace(/\/+$/, ""),
    appOrigins,
    docs: e.API_DOCS ?? e.NODE_ENV !== "production",
    trustProxy,
  };
}
