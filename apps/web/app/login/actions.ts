"use server";

import { headers } from "next/headers";
import { createClient } from "@/src/lib/supabase/server";
import { logError } from "@/app/lib/log";
import { TENANCY_ENABLED } from "@/app/lib/server/tenancy";

/**
 * Writes a `login` audit event (one per practice the user belongs to) with
 * the client's IP and user agent. Called right after a successful sign-in.
 * Never blocks sign-in: failures are logged by error code only.
 */
export async function recordLogin(): Promise<void> {
  if (!TENANCY_ENABLED) return;
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    if (!data.user) return;

    const requestHeaders = await headers();
    const ip =
      requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      requestHeaders.get("x-real-ip") ||
      null;

    const { error } = await supabase.schema("kashcare").rpc("log_login", {
      p_ip: ip,
      p_user_agent: requestHeaders.get("user-agent"),
    });
    if (error) logError("auth.log_login_failed", error);
  } catch (error) {
    logError("auth.log_login_failed", error);
  }
}
