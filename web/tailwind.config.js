// Copyright 2026 Blockchain AI Sentinel contributors
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

// Tailwind scan targets are Rust files: view! markup lives inline in .rs.
/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: "class",
  content: ["./ui/src/**/*.rs", "./ui/index.html"],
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
        "hazard-text": "rgb(var(--hazard-text-rgb) / <alpha-value>)",
        "hazard-dim": "rgb(var(--hazard-dim-rgb) / <alpha-value>)",
        "hazard-glass": "var(--hazard-glass)",
        "hazard-hair": "var(--hazard-hair)",
        "hazard-muted": "var(--hazard-muted)",
      },
      fontFamily: {
        sans: ["var(--font-sans)"],
        mono: ["var(--font-mono)"],
      },
    },
  },
  // No Tailwind plugins: the port uses core utilities only, so the
  // standalone Tailwind CLI (no Node) can compile the stylesheet.
};
