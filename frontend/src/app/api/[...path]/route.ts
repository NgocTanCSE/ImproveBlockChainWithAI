import { NextRequest, NextResponse } from "next/server";
import { AUTH_COOKIE_NAME, stripAuthCookie } from "@/lib/auth-cookie";

const GATEWAY_URL = process.env.BACKEND_URL || "http://api-gateway:8001";
const BACKEND_FALLBACK_URL = process.env.BACKEND_FALLBACK_URL || "http://localhost:8000";

function forwardHeaders(request: NextRequest): Headers {
  const headers = new Headers();
  const contentType = request.headers.get("content-type");
  const accept = request.headers.get("accept");

  // Prefer an explicit Authorization header; otherwise exchange the httpOnly
  // login cookie for a Bearer token. The token is never logged.
  const authorization = request.headers.get("authorization");
  const cookieToken = request.cookies.get(AUTH_COOKIE_NAME)?.value;
  if (authorization) {
    headers.set("authorization", authorization);
  } else if (cookieToken) {
    headers.set("authorization", `Bearer ${cookieToken}`);
  }

  if (contentType) headers.set("content-type", contentType);
  if (accept) headers.set("accept", accept);

  // Forward only non-auth cookies; the backend must not see sentinel_token.
  const cookies = stripAuthCookie(request.headers.get("cookie"));
  if (cookies) headers.set("cookie", cookies);

  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  const host = request.headers.get("host");
  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProto = request.headers.get("x-forwarded-proto");

  if (origin) headers.set("origin", origin);
  if (referer) headers.set("referer", referer);
  if (host) headers.set("host", host);
  if (forwardedHost) headers.set("x-forwarded-host", forwardedHost);
  if (forwardedProto) headers.set("x-forwarded-proto", forwardedProto);

  return headers;
}

async function toClientResponse(response: Response): Promise<NextResponse> {
  const contentType = response.headers.get("content-type") || "";

  if (contentType.includes("application/json")) {
    const data = await response.json();
    return NextResponse.json(data, { status: response.status });
  }

  const text = await response.text();
  return new NextResponse(text, {
    status: response.status,
    headers: {
      "content-type": contentType || "text/plain; charset=utf-8",
    },
  });
}

async function proxy(request: NextRequest, params: { path: string[] }, method: string): Promise<NextResponse> {
  const searchParams = request.nextUrl.searchParams.toString();
  const path = params.path.join("/");
  const query = searchParams ? `?${searchParams}` : "";

  const requestBody = method === "GET" || method === "DELETE" ? undefined : await request.text();

  async function tryUrl(baseUrl: string): Promise<Response | null> {
    const url = `${baseUrl}/${path}${query}`;
    try {
      const response = await fetch(url, {
        method,
        headers: forwardHeaders(request),
        body: requestBody,
      });
      return response;
    } catch {
      return null;
    }
  }

  let response = await tryUrl(GATEWAY_URL);
  if (!response || response.status >= 500) {
    const fallbackResponse = await tryUrl(BACKEND_FALLBACK_URL);
    if (fallbackResponse) {
      response = fallbackResponse;
    }
  }
  if (!response) {
    return NextResponse.json({ error: "Failed to fetch from backend" }, { status: 502 });
  }
  return toClientResponse(response);
}

export async function GET(request: NextRequest, { params }: { params: { path: string[] } }) {
  return proxy(request, params, "GET");
}

export async function POST(request: NextRequest, { params }: { params: { path: string[] } }) {
  return proxy(request, params, "POST");
}

export async function PUT(request: NextRequest, { params }: { params: { path: string[] } }) {
  return proxy(request, params, "PUT");
}

export async function DELETE(request: NextRequest, { params }: { params: { path: string[] } }) {
  return proxy(request, params, "DELETE");
}
