/**
 * @jest-environment node
 */
import { NextRequest } from "next/server";
import { GET } from "@/app/api/[...path]/route";

function apiRequest(path: string, cookie?: string, authorization?: string): NextRequest {
  const headers: Record<string, string> = {};
  if (cookie) headers.cookie = cookie;
  if (authorization) headers.authorization = authorization;
  return new NextRequest(`http://localhost:3000/api/${path}`, { headers });
}

const params = { params: { path: ["ops", "system", "organizations"] } };

describe("API proxy authorization", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("exchanges the httpOnly cookie for a Bearer header", async () => {
    const fetchMock = jest.fn(async () =>
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    await GET(apiRequest("ops/system/organizations", "sentinel_token=tok-123; theme=dark"), params);

    const [url, init] = (fetchMock as jest.Mock).mock.calls[0];
    expect(String(url)).toContain("/ops/system/organizations");
    const headers = new Headers((init as RequestInit).headers);
    expect(headers.get("authorization")).toBe("Bearer tok-123");
    // The auth cookie itself must not leak to the backend.
    expect(headers.get("cookie")).toBe("theme=dark");
  });

  it("keeps an explicit Authorization header when supplied", async () => {
    const fetchMock = jest.fn(async () =>
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    await GET(
      apiRequest("ops/system/organizations", "sentinel_token=cookie-tok", "Bearer explicit-tok"),
      params,
    );

    const [, init] = (fetchMock as jest.Mock).mock.calls[0];
    const headers = new Headers((init as RequestInit).headers);
    expect(headers.get("authorization")).toBe("Bearer explicit-tok");
  });

  it("sends no Authorization header when neither cookie nor header exists", async () => {
    const fetchMock = jest.fn(async () =>
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    await GET(apiRequest("ops/system/organizations"), params);

    const [, init] = (fetchMock as jest.Mock).mock.calls[0];
    const headers = new Headers((init as RequestInit).headers);
    expect(headers.get("authorization")).toBeNull();
  });
});
