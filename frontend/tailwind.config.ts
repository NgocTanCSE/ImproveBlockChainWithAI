import type { Config } from "tailwindcss";

/*
 * =====================================================================
 * Token contract — MUST stay in sync with src/app/globals.css :root.
 * globals.css is the rendered source of truth; this file mirrors it so
 * Tailwind utilities resolve to the same values.
 * =====================================================================
 */

const config: Config = {
  darkMode: "class",
  content: [
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        canvas: "rgb(var(--canvas-rgb) / <alpha-value>)",
        deck: "rgb(var(--deck-rgb) / <alpha-value>)",
        panel: "rgb(var(--panel-rgb) / <alpha-value>)",
        elev: "rgb(var(--elev-rgb) / <alpha-value>)",
        frame: "rgb(var(--frame-rgb) / <alpha-value>)",
        hair: "var(--hair)",

        phosphor: "rgb(var(--phosphor-rgb) / <alpha-value>)",
        dim: "rgb(var(--dim-rgb) / <alpha-value>)",
        ghost: "rgb(var(--ghost-rgb) / <alpha-value>)",

        hazard: "rgb(var(--hazard-rgb) / <alpha-value>)",
        "hazard-dim": "rgb(var(--hazard-dim-rgb) / <alpha-value>)",
        "hazard-glass": "var(--hazard-glass)",
        "hazard-hair": "var(--hazard-hair)",
        "hazard-muted": "var(--hazard-muted)",
      },
      fontFamily: {
        sans: ["var(--font-sans)"],
        mono: ["var(--font-mono)"],
      },
      fontSize: {
        // micro-typography scale (mono data)
        "[10px]": "0.625rem",
        "[11px]": "0.6875rem",
        "[12px]": "0.75rem",
        "[13px]": "0.8125rem",
      },
      spacing: {
        "sidebar": "var(--sidebar-w)",
        "sidebar-collapsed": "var(--sidebar-collapsed)",
        "stripe": "var(--stripe-h)",
      },
      boxShadow: {
        none: "none",
      },
      animation: {
        "live-pulse": "live-pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
      },
      keyframes: {
        "live-pulse": {
          "0%, 100%": { borderColor: "rgba(234,234,234,0.16)" },
          "50%": { borderColor: "rgba(234,234,234,0.35)" },
        },
        "ticker-scroll": {
          "0%": { transform: "translateX(0)" },
          "100%": { transform: "translateX(-50%)" },
        },
      },
      transitionDuration: {
        "60": "60ms",
        "120": "120ms",
      },
    },
  },
  plugins: [],
};

export default config;