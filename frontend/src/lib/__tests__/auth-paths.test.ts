import {
  DASHBOARD_PATH,
  isAuthPath,
  isPublicPath,
  loginRedirectPath,
  safeNextPath,
} from "../auth-paths";

describe("auth path rules", () => {
  describe("isPublicPath", () => {
    it("treats the login page as public", () => {
      expect(isPublicPath("/login")).toBe(true);
    });

    it("treats auth route handlers as public", () => {
      expect(isPublicPath("/api/auth/login")).toBe(true);
      expect(isPublicPath("/api/auth/logout")).toBe(true);
      expect(isPublicPath("/api/auth")).toBe(true);
    });

    it("treats static assets as public", () => {
      expect(isPublicPath("/_next/static/chunk.js")).toBe(true);
      expect(isPublicPath("/favicon.ico")).toBe(true);
      expect(isPublicPath("/logo.png")).toBe(true);
    });

    it("protects dashboards and insights routes", () => {
      expect(isPublicPath("/reporting/dashboard")).toBe(false);
      expect(isPublicPath("/insights/wallet/0xabc")).toBe(false);
      expect(isPublicPath("/user/dashboard")).toBe(false);
    });

    it("does not treat the general API proxy as public", () => {
      expect(isPublicPath("/api/ops/system/api-keys")).toBe(false);
    });

    it("does not treat JSON-suffixed API paths as static assets", () => {
      expect(isPublicPath("/api/ops/system/export.json")).toBe(false);
      expect(isPublicPath("/research/notes.json")).toBe(true);
    });
  });

  describe("isAuthPath", () => {
    it("matches the login page only", () => {
      expect(isAuthPath("/login")).toBe(true);
      expect(isAuthPath("/login/")).toBe(true);
      expect(isAuthPath("/login-help")).toBe(false);
      expect(isAuthPath("/reporting/dashboard")).toBe(false);
    });
  });

  describe("safeNextPath", () => {
    it("falls back to the dashboard when no target is supplied", () => {
      expect(safeNextPath(null)).toBe(DASHBOARD_PATH);
      expect(safeNextPath("")).toBe(DASHBOARD_PATH);
    });

    it("accepts internal absolute paths", () => {
      expect(safeNextPath("/insights/wallet/0xabc")).toBe("/insights/wallet/0xabc");
    });

    it("rejects protocol-relative and external URLs", () => {
      expect(safeNextPath("//evil.example/x")).toBe(DASHBOARD_PATH);
      expect(safeNextPath("https://evil.example/x")).toBe(DASHBOARD_PATH);
    });

    it("does not bounce back to the login page", () => {
      expect(safeNextPath("/login")).toBe(DASHBOARD_PATH);
    });
  });

  describe("loginRedirectPath", () => {
    it("encodes the original destination", () => {
      expect(loginRedirectPath("/reporting/dashboard", "?feature=4")).toBe(
        "/login?next=%2Freporting%2Fdashboard%3Ffeature%3D4",
      );
    });
  });
});
