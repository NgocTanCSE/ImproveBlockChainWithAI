/**
 * Shared auth constants and helpers used by the auth route handlers and proxy.
 *
 * The browser never sees the access token: it lives in an httpOnly cookie and
 * is exchanged for an `Authorization: Bearer` header inside the proxy.
 */

export const AUTH_COOKIE_NAME = "sentinel_token";

export const AUTH_COOKIE_MAX_AGE_SECONDS = 3600;

export function resolveBackendUrl(): string {
  const raw = (process.env.BACKEND_URL || "http://127.0.0.1:8000").trim();
  return raw.endsWith("/") ? raw.slice(0, -1) : raw;
}

export function authCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: AUTH_COOKIE_MAX_AGE_SECONDS,
  };
}

/** Remove our auth cookie from a raw Cookie header, keeping unrelated cookies. */
export function stripAuthCookie(cookieHeader: string | null): string {
  if (!cookieHeader) return "";
  return cookieHeader
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part && !part.startsWith(`${AUTH_COOKIE_NAME}=`))
    .join("; ");
}
