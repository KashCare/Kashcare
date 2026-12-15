import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "./src/lib/supabase/proxy";

const protectedPaths = [
  "/onboarding",
  "/dashboard",
  "/calendar",
  "/assessments",
  "/activity-library",
  "/clients",
  "/sessions",
  "/finances",
  "/insights",
  "/team",
  "/audit",
  "/invite",
  "/reports",
  "/choose-role",
  "/clinic",
  "/portal",
  "/reset-password",
];

export async function proxy(request: NextRequest) {
  const { response, authenticated } = await updateSession(request);
  const { pathname, search } = request.nextUrl;
  const demoAuthenticated =
    process.env.NODE_ENV !== "production" &&
    request.cookies.get("kashcare_demo")?.value === "1";
  const requiresAuthentication = protectedPaths.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`)
  );

  if (!requiresAuthentication || authenticated || demoAuthenticated) {
    return response;
  }

  const loginUrl = request.nextUrl.clone();
  loginUrl.pathname = "/login";
  loginUrl.search = "";
  loginUrl.searchParams.set("next", `${pathname}${search}`);

  const redirectResponse = NextResponse.redirect(loginUrl);
  for (const cookie of response.cookies.getAll()) {
    redirectResponse.cookies.set(cookie);
  }

  for (const header of ["cache-control", "expires", "pragma"]) {
    const value = response.headers.get(header);
    if (value) {
      redirectResponse.headers.set(header, value);
    }
  }

  return redirectResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
