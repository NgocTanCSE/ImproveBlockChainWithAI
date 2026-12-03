/**
 * @jest-environment node
 */
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";

function request(path: string, token?: string, authorization?: string): NextRequest {
  const headers: Record<string, string> = {};
  if (authorization) headers.authorization = authorization;
  const req = new NextRequest(`http://localhost:3000${path}`, { headers });
  if (token) req.cookies.set("sentinel_token", token);
  return req;
}

describe("middleware route protection", () => {
  it("redirects an unauthenticated dashboard request to /login with a next target", () => {
    const response = middleware(request("/reporting/dashboard?feature=4"));

    expect(response.status).toBe(307);
    const location = response.headers.get("location") || "";
    expect(location).toContain("/login");
    expect(decodeURIComponent(location)).toContain("next=/reporting/dashboard?feature=4");
  });

  it("lets an authenticated dashboard request through", () => {
    const response = middleware(request("/reporting/dashboard", "token"));

    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("allows the login page when unauthenticated", () => {
    const response = middleware(request("/login"));

    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("sends an authenticated visitor away from /login", () => {
    const response = middleware(request("/login", "token"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain("/reporting/dashboard");
  });

  it("does not gate the auth route handlers", () => {
    const response = middleware(request("/api/auth/login"));

    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("returns a JSON 401 for unauthenticated API calls instead of a redirect", async () => {
    const response = middleware(request("/api/ops/system/organizations"));

    expect(response.status).toBe(401);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ error: "Unauthorized" });
  });

  it("lets an API call through when it carries a Bearer header", () => {
    const response = middleware(
      request("/api/ops/system/organizations", undefined, "Bearer machine-token"),
    );

    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("allows static assets without a session", () => {
    for (const path of ["/_next/static/chunk.js", "/logo.png", "/favicon.ico"]) {
      const response = middleware(request(path));
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-next")).toBe("1");
    }
  });
});
