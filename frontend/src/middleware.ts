import { NextRequest, NextResponse } from "next/server";
import { AUTH_COOKIE_NAME } from "@/lib/auth-cookie";
import {
  DASHBOARD_PATH,
  isAuthPath,
  isPublicPath,
  loginRedirectPath,
} from "@/lib/auth-paths";

/** JSON 401 for API callers: a redirect to /login would break `fetch`. */
function unauthorizedApiResponse(): NextResponse {
  const response = NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const token = request.cookies.get(AUTH_COOKIE_NAME)?.value;
  // Machine clients may present a Bearer token directly instead of the cookie
  // set by the login route handler; the proxy forwards it unchanged.
  const hasAuthorization = Boolean(request.headers.get("authorization"));

  if (isAuthPath(pathname)) {
    if (token) {
      const url = request.nextUrl.clone();
      url.pathname = DASHBOARD_PATH;
      url.search = "";
      return NextResponse.redirect(url);
    }
    return NextResponse.next();
  }

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  if (!token && !hasAuthorization) {
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      return unauthorizedApiResponse();
    }
    const loginUrl = new URL(loginRedirectPath(pathname, search), request.url);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  // API routes are matched so unauthenticated `/api/*` calls fail fast with a
  // JSON 401; `/api/auth/*` stays public (see `isPublicPath`). The proxy still
  // does the final Bearer injection for authenticated requests.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
