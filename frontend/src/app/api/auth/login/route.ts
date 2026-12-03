import { NextRequest, NextResponse } from "next/server";
import {
  AUTH_COOKIE_NAME,
  authCookieOptions,
  resolveBackendUrl,
} from "@/lib/auth-cookie";

export const dynamic = "force-dynamic";

type LoginBody = {
  username?: unknown;
  password?: unknown;
};

function badRequest(): NextResponse {
  return NextResponse.json({ error: "Invalid username or password" }, { status: 401 });
}

export async function POST(request: NextRequest) {
  let body: LoginBody;
  try {
    body = (await request.json()) as LoginBody;
  } catch {
    return badRequest();
  }

  const username = typeof body?.username === "string" ? body.username.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!username || !password) {
    return badRequest();
  }

  const form = new URLSearchParams();
  form.set("username", username);
  form.set("password", password);

  let backendResponse: Response;
  try {
    backendResponse = await fetch(`${resolveBackendUrl()}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      cache: "no-store",
    });
  } catch {
    return NextResponse.json({ error: "Authentication service unavailable" }, { status: 502 });
  }

  if (!backendResponse.ok) {
    // Never echo backend detail: login failures are intentionally generic.
    return badRequest();
  }

  let payload: Record<string, unknown>;
  try {
    payload = (await backendResponse.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Authentication service returned an invalid response" }, { status: 502 });
  }

  const accessToken = typeof payload?.access_token === "string" ? payload.access_token : "";
  if (!accessToken) {
    return NextResponse.json({ error: "Authentication service returned no token" }, { status: 502 });
  }

  const user = payload?.user && typeof payload.user === "object" ? payload.user : null;

  const response = NextResponse.json({ user });
  response.cookies.set(AUTH_COOKIE_NAME, accessToken, authCookieOptions());
  response.headers.set("Cache-Control", "no-store");
  return response;
}
