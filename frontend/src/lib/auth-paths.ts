/**
 * Route classification for middleware. Kept as a pure module so the rules can
 * be unit tested without booting the Next.js edge runtime.
 */

export const DASHBOARD_PATH = "/reporting/dashboard";
export const LOGIN_PATH = "/login";

const PUBLIC_PREFIXES = [
  "/login",
  "/api/auth/",
  "/_next/",
  "/favicon.ico",
];

const PUBLIC_EXACT = ["/api/auth"];

const STATIC_FILE_PATTERN =
  /\.(?:ico|png|jpg|jpeg|gif|svg|webp|avif|css|js|map|woff|woff2|ttf|otf|eot|txt|xml|json|webmanifest)$/i;

export function isPublicPath(pathname: string): boolean {
  if (!pathname) return false;
  if (PUBLIC_EXACT.includes(pathname)) return true;
  if (PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return true;
  if (pathname.startsWith("/_next/")) return true;
  if (pathname === "/favicon.ico" || pathname === "/robots.txt") return true;
  // Static assets are public, but an `/api/**` path ending in `.json` is data,
  // not an asset, and must still prove it is authenticated.
  if (!pathname.startsWith("/api/") && STATIC_FILE_PATTERN.test(pathname)) return true;
  return false;
}

export function isAuthPath(pathname: string): boolean {
  return pathname === LOGIN_PATH || pathname.startsWith(`${LOGIN_PATH}/`);
}

/** Build a safe `next` target: internal absolute paths only. */
export function safeNextPath(next: string | null | undefined): string {
  if (!next) return DASHBOARD_PATH;
  if (!next.startsWith("/") || next.startsWith("//")) return DASHBOARD_PATH;
  if (isAuthPath(next)) return DASHBOARD_PATH;
  return next;
}

export function loginRedirectPath(pathname: string, search = ""): string {
  const target = `${pathname}${search}`;
  return `${LOGIN_PATH}?next=${encodeURIComponent(target)}`;
}
