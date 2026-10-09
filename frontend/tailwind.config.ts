import type { Config } from "tailwindcss";

/* 5-color terminal discipline (app-wide):
   canvas #090A0C · surface #171A21 · text #F0F3F6 · dim #6B7685 ·
   accent/risk #FF3B00 (Safety Orange = single accent + critical).
   Every non-palette hue is remapped below → no green / cyan / amber / neon
   leaks anywhere in `src`. */
const _scale = (c: string) =>
  Object.fromEntries([50, 100, 200, 300, 400, 500, 600, 700, 800, 900].map((n) => [`${n}`, c]));

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        /* Canvas / surfaces / borders / text (dark-slate family — 1 hue) */
        "bg-primary": "#090A0C",
        "bg-panel": "#171A21",
        "bg-elevated": "#1A1E27",
        "bg-grid": "#0F1115",
        "border-weak": "rgba(240, 243, 246, 0.07)",
        "border-warm": "rgba(240, 243, 246, 0.12)",
        "border-strong": "#171A21",

        "text-primary": "#F0F3F6",
        "text-secondary": "#6B7685",
        "text-muted": "#6B7685",

        /* Single accent — Safety Orange (risk / block / active / up) */
        "risk-orange": "#FF3B00",
        "risk-orange-bg": "rgba(255, 59, 0, 0.08)",
        "risk-orange-border": "rgba(255, 59, 0, 0.30)",

        /* Accent repurposed from emerald → Safety Orange (NO green) */
        "accent-green": "#FF3B00",
        "accent-green-hover": "#e63300",
        "accent-green-bg": "rgba(255, 59, 0, 0.06)",
        "accent-green-border": "rgba(255, 59, 0, 0.20)",

        /* Legacy aliases — repointed to the 5-color palette (no cyan/amber neon) */
        "accent-red": "#FF3B00",
        "accent-red-dark": "#FF3B00",
        "accent-cyan": "#6B7685",
        "accent-amber": "#6B7685",
        "accent-blue": "#6B7685",

        /* Risk tiers (terminal palette) */
        "risk-low": "#6B7685",
        "risk-medium": "#6B7685",
        "risk-high": "#FF3B00",
        "risk-critical": "#FF3B00",

        /* --- Core hue overrides: remap every stray neon to 5 colors --- */
        ...Object.entries({
          green: "#6B7685",
          emerald: "#6B7685",
          lime: "#6B7685",
          teal: "#6B7685",
          cyan: "#6B7685",
          amber: "#6B7685",
          yellow: "#6B7685",
          blue: "#6B7685",
          purple: "#6B7685",
          pink: "#6B7685",
          indigo: "#6B7685",
          violet: "#6B7685",
          sky: "#6B7685",
          fuchsia: "#6B7685",
          red: "#FF3B00",
          rose: "#FF3B00",
          orange: "#FF3B00",
        }).reduce((acc, [k, v]) => ({ ...acc, [k]: _scale(v) }), {}),
      },
      fontFamily: {
        sans: ['"Geist"', "Inter", "-apple-system", "BlinkMacSystemFont", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "SFMono-Regular", "monospace"],
      },
      boxShadow: {
        "panel": "0 4px 24px -2px rgba(0, 0, 0, 0.45)",
        "card-highlight": "inset 0 1px 0 0 rgba(255, 255, 255, 0.04)",
        "glow-green": "0 0 20px -3px rgba(255, 59, 0, 0.18)", /* repurposed → orange (no green) */
        "glow-orange": "0 0 20px -3px rgba(255, 59, 0, 0.18)",
      },
      animation: {
        "pulse-slow": "pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite",
        "pulse-live": "pulse 1.6s cubic-bezier(0.4, 0, 0.6, 1) infinite",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};

export default config;
