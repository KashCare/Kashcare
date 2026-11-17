import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/src/lib/supabase/server";

const allowedNextPaths = new Set([
  "/onboarding",
  "/dashboard",
  "/clinic",
  "/portal",
  "/reset-password",
]);
const redirectBase = "https://kashcare.invalid";

function getSafeNextPath(value: string | null) {
  try {
    const destination = new URL(value || "/onboarding", redirectBase);
    if (
      destination.origin === redirectBase &&
      allowedNextPaths.has(destination.pathname)
    ) {
      return `${destination.pathname}${destination.search}${destination.hash}`;
    }
  } catch {
    return "/onboarding";
  }

  return "/onboarding";
}

function redirectToLogin(request: NextRequest) {
  const loginUrl = new URL("/login", request.url);
  loginUrl.searchParams.set("error", "callback");
  return NextResponse.redirect(loginUrl);
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  if (!code) {
    return redirectToLogin(request);
  }

  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      return redirectToLogin(request);
    }

    const nextPath = getSafeNextPath(request.nextUrl.searchParams.get("next"));
    return NextResponse.redirect(new URL(nextPath, request.url));
  } catch {
    return redirectToLogin(request);
  }
}
