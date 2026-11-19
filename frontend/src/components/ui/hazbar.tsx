import * as React from "react";
import { cn } from "@/lib/utils";

/*
 * HAZBAR — horizontal hazard fill for risk / progress / SLO burn.
 */

type HazbarProps = {
  value: number;          // 0..100
  max?: number;
  label?: string;
  className?: string;
};

export function Hazbar({ value, max = 100, label, className }: HazbarProps) {
  const pct = Math.min(100, Math.max(0, (value / max) * 100));
  return (
    <div className={cn("space-y-1", className)}>
      {label && (
        <div className="flex items-center justify-between">
          <span className="font-mono text-[0.625rem] uppercase tracking-[0.06em] text-ghost">{label}</span>
          <span className="font-mono text-[0.625rem] text-dim">{pct.toFixed(0)}%</span>
        </div>
      )}
      <div className="h-1 bg-hair overflow-hidden">
        <div className="h-full bg-hazard" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}