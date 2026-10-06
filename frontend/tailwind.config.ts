import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        /* Precision Stealth FinTech palette */
        "bg-primary": "#090B0E",
        "bg-panel": "#11141A",
        "bg-elevated": "#181C24",
        "bg-grid": "#141820",
        "border-weak": "rgba(255, 255, 255, 0.08)",
        "border-warm": "rgba(255, 255, 255, 0.16)",
        "border-strong": "#2E3440",
        "text-primary": "#F1F3F9",
        "text-secondary": "#9CA3AF",
        "text-muted": "#606775",
        "accent-red": "#EF4444",
        "accent-red-dark": "#DC2626",
        "accent-green": "#10B981",
        "accent-green-hover": "#059669",
        "accent-cyan": "#06B6D4",
        "accent-amber": "#F59E0B",
        "risk-low": "#64748B",
        "risk-medium": "#10B981",
        "risk-high": "#F59E0B",
        "risk-critical": "#EF4444",
      },
      fontFamily: {
        sans: ['"Geist"', "Inter", "-apple-system", "BlinkMacSystemFont", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "SFMono-Regular", "monospace"],
      },
      boxShadow: {
        "panel": "0 4px 24px -2px rgba(0, 0, 0, 0.45)",
        "glow-green": "0 0 20px -3px rgba(16, 185, 129, 0.25)",
        "glow-red": "0 0 20px -3px rgba(239, 68, 68, 0.25)",
        "card-highlight": "inset 0 1px 0 0 rgba(255, 255, 255, 0.08)",
      },
      animation: {
        "pulse-slow": "pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};

export default config;
