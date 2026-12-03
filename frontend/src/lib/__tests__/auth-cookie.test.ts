import { stripAuthCookie } from "../auth-cookie";

describe("stripAuthCookie", () => {
  it("removes the sentinel_token cookie", () => {
    expect(stripAuthCookie("sentinel_token=abc123; theme=dark")).toBe("theme=dark");
  });

  it("returns an empty string when only the auth cookie is present", () => {
    expect(stripAuthCookie("sentinel_token=abc123")).toBe("");
  });

  it("handles a null header", () => {
    expect(stripAuthCookie(null)).toBe("");
  });

  it("leaves unrelated cookies untouched", () => {
    expect(stripAuthCookie("theme=dark; locale=en")).toBe("theme=dark; locale=en");
  });
});
