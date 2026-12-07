import { NextResponse } from "next/server";

export async function POST(request: Request) {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Demo login is disabled" }, { status: 403 });
  }

  const body = await request.json();
  if (body.email !== "demo@kashcare.app" || body.password !== "Demo@1234") {
    return NextResponse.json({ error: "Invalid demo credentials" }, { status: 401 });
  }

  const response = NextResponse.json({ authenticated: true });
  response.cookies.set("kashcare_demo", "1", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
  });
  return response;
}
