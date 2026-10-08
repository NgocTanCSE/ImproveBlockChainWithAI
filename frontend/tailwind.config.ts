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
        /* Monochromatic Hitech palette */
        "bg-primary": "#171717",
        "bg-panel": "#202020",
        "bg-elevated": "#262626",
        "bg-grid": "#1A1A1A",
        "border-weak": "#404040",
        "border-warm": "#525252",
        "border-strong": "#404040",
        "text-primary": "#FFFFFF",
        "text-secondary": "#A3A3A3",
        "text-muted": "#737373",
        "accent-lemon": "#FDE047",
        "accent-red": "#FDE047",
        "accent-red-dark": "#EAB308",
        "accent-green": "#10B981",
        "accent-green-hover": "#059669",
        "accent-cyan": "#A3A3A3",
        "accent-amber": "#A3A3A3",
        "risk-low": "#737373",
        "risk-medium": "#A3A3A3",
        "risk-high": "#D4D4D8",
        "risk-critical": "#FDE047",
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
