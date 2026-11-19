import * as React from "react";
import { cn } from "@/lib/utils";

/*
 * TICKER — auto-scrolling live alert stream with fade masks.
 */

type TickerProps = {
  items: { label: string; value: string; tone?: "hazard" | "dim" }[];
  className?: string;
};

export function Ticker({ items, className }: TickerProps) {
  if (items.length === 0) return null;
  return (
    <div className={cn("ticker", className)}>
      <div className="flex gap-4 animate-[ticker-scroll_20s_linear] whitespace-nowrap" style={{ animationDuration: `${Math.max(8, items.length * 1.5)}s` }}>
        {[...items, ...items, ...items].map((it, i) => (
          <span
            key={i}
            className={cn(
              "font-mono text-[0.65rem] uppercase tracking-[0.06em] whitespace-nowrap",
              it.tone === "hazard" ? "text-hazard" : "text-dim"
            )}
          >
            [{it.label}] {it.value} {"//"}
          </span>
        ))}
      </div>
    </div>
  );
}