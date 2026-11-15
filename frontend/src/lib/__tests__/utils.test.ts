import { cn, formatAddress, formatEth, formatNumber, getRiskColor, getRiskLevel, getStatusColor } from "../utils";

describe("lib/utils (src/lib/utils.ts)", () => {
  describe("cn", () => {
    it("merges class names", () => {
      expect(cn("text-sm", "font-bold")).toBe("text-sm font-bold");
    });

    it("skips falsy values", () => {
      expect(cn("text-sm", false, 0, "", null, undefined, "font-bold")).toBe("text-sm font-bold");
    });

    it("merges conflicting tailwind classes via twMerge", () => {
      expect(cn("p-4", "p-2")).toBe("p-2");
      expect(cn("text-red-500", "text-green-500")).toBe("text-green-500");
    });
  });

  describe("formatAddress", () => {
    it("truncates a long address", () => {
      expect(formatAddress("0x1234567890abcdef1234567890abcdef12345678")).toBe("0x1234...5678");
    });

    it("returns empty string for falsy input", () => {
      expect(formatAddress("")).toBe("");
    });
  });

  describe("formatEth", () => {
    it("converts wei to eth", () => {
      expect(formatEth(1000000000000000000)).toBe("1.00");
    });

    it("returns 0.00 for undefined/null/empty", () => {
      expect(formatEth(undefined)).toBe("0.00");
      expect(formatEth(null)).toBe("0.00");
      expect(formatEth("")).toBe("0.00");
    });

    it("handles bigints", () => {
      expect(formatEth(BigInt(1000000000000000000))).toBe("1.00");
    });

    it("handles invalid values", () => {
      expect(formatEth("not-a-number")).toBe("0.00");
    });
  });

  describe("formatNumber", () => {
    it("formats large numbers with suffixes", () => {
      expect(formatNumber(2500)).toBe("2.50K");
      expect(formatNumber(2500000)).toBe("2.50M");
      expect(formatNumber(2500000000)).toBe("2.50B");
    });

    it("returns 0 for null/undefined", () => {
      expect(formatNumber(null)).toBe("0");
      expect(formatNumber(undefined)).toBe("0");
    });
  });

  describe("getRiskColor", () => {
    it("maps score ranges to colors", () => {
      expect(getRiskColor(95)).toBe("text-cyber-neon-red");
      expect(getRiskColor(80)).toBe("text-cyber-neon-orange");
      expect(getRiskColor(60)).toBe("text-cyber-neon-yellow");
      expect(getRiskColor(30)).toBe("text-cyber-neon-green");
    });
  });

  describe("getRiskLevel", () => {
    it("maps score ranges to levels", () => {
      expect(getRiskLevel(95)).toBe("CRITICAL");
      expect(getRiskLevel(80)).toBe("HIGH");
      expect(getRiskLevel(60)).toBe("MEDIUM");
      expect(getRiskLevel(30)).toBe("LOW");
    });
  });

  describe("getStatusColor", () => {
    it("maps status strings to colors", () => {
      expect(getStatusColor("active")).toContain("text-cyber-neon-green");
      expect(getStatusColor("under_review")).toContain("text-cyber-neon-yellow");
      expect(getStatusColor("suspended")).toContain("text-cyber-neon-orange");
      expect(getStatusColor("frozen")).toContain("text-cyber-neon-red");
    });

    it("defaults for unknown status", () => {
      expect(getStatusColor("unknown")).toContain("text-cyber-text-muted");
    });
  });
});
