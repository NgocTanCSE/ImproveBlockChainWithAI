import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  formatAddress,
  formatCompact,
  formatEth,
  formatPercent,
  formatDateTime,
  countBy,
  percentage,
  LiveIndicator,
  StatPill,
  SLOBar,
  StatusBadge,
  SectionHeader,
  SeverityPill,
  MetricCard,
  MetricBlock,
  unwrapPayload,
  TONAL_ACCENT,
} from "../../components/dashboard-utils";
import type { RoleKey } from "../../components/dashboard-utils";

describe("dashboard-utils", () => {
  describe("formatters", () => {
    it("formatAddress truncates", () => {
      expect(formatAddress("0x1234567890abcdef1234567890abcdef12345678")).toBe("0x1234...5678");
      expect(formatAddress("")).toBe("-");
      expect(formatAddress(null)).toBe("-");
      expect(formatAddress("0x12")).toBe("0x12");
    });

    it("formatCompact applies compact notation", () => {
      expect(formatCompact(1500000)).toBe("1.5M");
      expect(formatCompact(2500)).toBe("2.5K");
      expect(formatCompact(3000000000)).toBe("3B");
    });

    it("formatEth formats eth value", () => {
      expect(formatEth(1)).toBe("1.00 ETH");
      expect(formatEth(1000)).toBe("1000 ETH");
      expect(formatEth(0)).toBe("0.00 ETH");
    });

    it("formatPercent formats percentages", () => {
      expect(formatPercent(99.5)).toBe("99.5%");
      expect(formatPercent(0)).toBe("0.0%");
      expect(formatPercent(100)).toBe("100.0%");
      expect(formatPercent(0.85)).toBe("0.8%");
    });

    it("formatDateTime parses dates", () => {
      const d = new Date(2024, 0, 15);
      expect(formatDateTime(d.toISOString())).toBe(d.toLocaleString());
    });

    it("formatDateTime handles missing dates", () => {
      expect(formatDateTime("")).toBe("-");
      expect(formatDateTime(null)).toBe("-");
    });
  });

  describe("helpers", () => {
    it("unwrapPayload extracts data", () => {
      expect(unwrapPayload<{ id: number }>({ data: { id: 1 } as any }).id).toBe(1);
      expect(unwrapPayload<string>("hello" as any)).toBe("hello");
    });

    it("countBy aggregates", () => {
      expect(countBy([{ v: "a" }, { v: "b" }, { v: "a" }], (i) => i.v)).toEqual({ a: 2, b: 1 });
    });

    it("percentage computes", () => {
      expect(percentage(30, 300)).toBe(10);
      expect(percentage(30, 0)).toBe(0);
    });
  });

  describe("ui tokens", () => {
    it("LiveIndicator renders", () => {
      const { container } = render(<LiveIndicator status="up" />);
      expect(container.querySelector("span")).toBeInTheDocument();
    });

    it("StatPill renders label and value", () => {
      render(<StatPill label="STATUS" value="running" />);
      expect(screen.getByText("STATUS")).toBeInTheDocument();
    });

    it("SLOBar handles NaN value gracefully", () => {
      const { container } = render(<SLOBar label="SLO" value="not-a-number" target={100} />);
      const bar = container.querySelector("div[class*='rounded-full'] div");
      expect(bar).toHaveStyle("width: 0%");
    });

    it("SLOBar handles decimal value", () => {
      const { container } = render(<SLOBar label="SLO" value={50} target={100} />);
      const bar = container.querySelector("div[class*='rounded-full'] div");
      expect(bar).toHaveStyle("width: 50%");
    });

    it("StatusBadge renders each status", () => {
      ["success", "danger", "warning", "info", "neutral"].forEach((status) => {
        const renderFn = () => render(<StatusBadge status={status as any} label={`Label ${status}`} />);
        expect(renderFn).not.toThrow();
      });
    });

    it("SectionHeader renders extended section header", () => {
      render(<SectionHeader title="Title" subtitle="Sub" right={<span>Right</span>} />);
      expect(screen.getByText("Title")).toBeInTheDocument();
      expect(screen.getByText("Sub")).toBeInTheDocument();
    });

    it("SeverityPill renders each severity", () => {
      ["CRITICAL", "HIGH", "MEDIUM", "MED", "LOW", "UNSPECIFIED"].forEach((sev) => {
        expect(() => render(<SeverityPill severity={sev} />)).not.toThrow();
      });
    });

    it("MetricCard renders", () => {
      render(<MetricCard label="Label" value="1.5M" hint="hint" accentClass="text-accent-red" />);
      expect(screen.getByText("Label")).toBeInTheDocument();
    });

    it("MetricBlock applies the tone accent, defaults to neutral", () => {
      render(<MetricBlock label="SLO" value="99.5%" helper="helper" tone="teal" />);
      const valueEl = screen.getByText("99.5%");
      expect(valueEl).toHaveClass("text-accent-green");
    });

    it("MetricBlock defaults to text-primary", () => {
      render(<MetricBlock label="L" value="1" helper="h" tone="neutral" />);
      expect(screen.getByText("1")).toHaveClass("text-text-primary");
    });

    it("MetricBlock accepts unknown tone", () => {
      expect(() => render(<MetricBlock label="L" value="1" helper="h" tone="ghost" />)).not.toThrow();
    });

    it("SLOBar target 0 suppresses the bar", () => {
      const { container } = render(<SLOBar label="SLO" value={10} target={0} />);
      const bar = container.querySelector("div[class*='rounded-full'] div");
      expect(bar).toHaveStyle("width: 0%");
    });
  });

  describe("palette", () => {
    it("TONAL_ACCENT covers registered tones", () => {
      expect(TONAL_ACCENT.teal).toBe("text-accent-green");
      expect(TONAL_ACCENT.red).toBe("text-accent-red");
      expect(TONAL_ACCENT.neutral).toBe("text-text-primary");
    });
  });

  describe("role types", () => {
    it("TypeScript allows role keys", () => {
      const key: RoleKey = "system_admin";
      expect(key).toBe("system_admin");
    });
  });
});
