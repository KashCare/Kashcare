/**
 * Public configuration for the browser. Only the Supabase URL, its
 * publishable key and the API URL are read; anything that looks like a
 * secret key is refused, so a misconfigured build can't ship one.
 */
export type AppEnv = { supabaseUrl: string; supabaseKey: string; apiUrl: string };

export type EnvResult = { ok: true; env: AppEnv } | { ok: false; problems: string[] };

type Source = Partial<Record<"VITE_SUPABASE_URL" | "VITE_SUPABASE_PUBLISHABLE_KEY" | "VITE_API_URL", string>>;

const isHttpUrl = (value: string | undefined) => {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
};

/** True for Supabase secret keys and legacy service-role JWTs. */
export function looksSecret(key: string): boolean {
  if (key.startsWith("sb_secret_")) return true;
  const parts = key.split(".");
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"))) as { role?: unknown };
    return payload.role === "service_role";
  } catch {
    return false;
  }
}

export function readEnv(source: Source): EnvResult {
  const problems: string[] = [];
  if (!isHttpUrl(source.VITE_SUPABASE_URL)) problems.push("VITE_SUPABASE_URL");
  const key = source.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";
  if (!key) problems.push("VITE_SUPABASE_PUBLISHABLE_KEY");
  else if (looksSecret(key)) problems.push("VITE_SUPABASE_PUBLISHABLE_KEY is a secret key: use the publishable key");
  if (!isHttpUrl(source.VITE_API_URL)) problems.push("VITE_API_URL");
  if (problems.length > 0) return { ok: false, problems };
  return {
    ok: true,
    env: {
      supabaseUrl: source.VITE_SUPABASE_URL!.replace(/\/+$/, ""),
      supabaseKey: key,
      apiUrl: source.VITE_API_URL!.replace(/\/+$/, ""),
    },
  };
}
