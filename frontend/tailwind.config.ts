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
        /* Brutalist CRT Terminal palette */
        "bg-primary": "#0A0A0A",
        "bg-panel": "#1A1A1A",
        "bg-elevated": "#2A2A2A",
        "bg-grid": "#1E1E24",
        "border-weak": "#525262",
        "border-warm": "#8888A0",
        "text-primary": "#EAEAEA",
        "text-secondary": "#A9A9B3",
        "text-muted": "#525262",
        "accent-red": "#E61919",
        "accent-red-dark": "#CC1619",
        "accent-green": "#4AF626",
        "risk-low": "#525262",
        "risk-medium": "#4AF626",
        "risk-high": "#FF8833",
        "risk-critical": "#E61919",
      },
      fontFamily: {
        mono: ['"JetBrains Mono"', "Courier New", "monospace"],
        sans: ["Inter", "-apple-system", "BlinkMacSystemFont", "sans-serif"],
      },
      borderRadius: {
        none: "0",
        DEFAULT: "0",
      },
      boxShadow: {
        /* Brutalist: no neon glows, only flat borders */
        "brutal-border": "0 0 0 2px #525262",
        "red-border": "0 0 0 2px #E61919",
      },
      animation: {
        "pulse-slow": "pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};

export default config;
