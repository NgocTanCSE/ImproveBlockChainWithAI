/**
 * @jest-environment node
 */
import { NextRequest } from "next/server";
import { POST } from "@/app/api/auth/login/route";
import { POST as LOGOUT } from "@/app/api/auth/logout/route";

function loginRequest(body: unknown): NextRequest {
  return new NextRequest("http://localhost:3000/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function backendJson(payload: unknown, ok = true, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("POST /api/auth/login", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("posts an OAuth2 form to /auth/login and hides the token behind a cookie", async () => {
    const fetchMock = jest.fn(async () =>
      backendJson({
        access_token: "jwt-from-backend",
        token_type: "bearer",
        user: { id: "u1", username: "analyst" },
      }),
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const response = await POST(loginRequest({ username: "analyst", password: "s3cret" }));

    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload).toEqual({ user: { id: "u1", username: "analyst" } });
    expect(JSON.stringify(payload)).not.toContain("jwt-from-backend");

    const setCookie = response.headers.get("set-cookie") || "";
    expect(setCookie).toContain("sentinel_token=jwt-from-backend");
    expect(setCookie.toLowerCase()).toContain("httponly");
    expect(setCookie.toLowerCase()).toContain("samesite=lax");
    expect(setCookie).toContain("Path=/");

    const [, init] = (fetchMock as jest.Mock).mock.calls[0];
    expect((init as RequestInit).headers).toMatchObject({
      "Content-Type": "application/x-www-form-urlencoded",
    });
    expect((init as RequestInit).body).toBe("username=analyst&password=s3cret");
  });

  it("returns a generic 401 when the backend rejects the credentials", async () => {
    global.fetch = jest.fn(async () =>
      backendJson({ detail: "Invalid username or password" }, false, 401),
    ) as unknown as typeof fetch;

    const response = await POST(loginRequest({ username: "analyst", password: "wrong" }));

    expect(response.status).toBe(401);
    expect(response.headers.get("set-cookie")).toBeNull();
    const payload = await response.json();
    expect(payload.error).toBe("Invalid username or password");
  });

  it("rejects an empty username without calling the backend", async () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;

    const response = await POST(loginRequest({ username: "  ", password: "x" }));

    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("POST /api/auth/logout", () => {
  it("clears the auth cookie", async () => {
    const response = await LOGOUT();

    expect(response.status).toBe(200);
    const setCookie = response.headers.get("set-cookie") || "";
    expect(setCookie).toContain("sentinel_token=");
    expect(setCookie).toContain("Max-Age=0");
  });
});
