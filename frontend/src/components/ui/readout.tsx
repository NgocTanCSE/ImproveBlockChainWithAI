import * as React from "react";
import { cn } from "@/lib/utils";

/*
 * READOUT — massive mono numeral. The macro-typography of telemetry.
 */

type ReadoutProps = {
  value: string | number;
  unit?: string;
  tone?: "default" | "hazard" | "dim";
  mono?: boolean;
  className?: string;
};

export function Readout({ value, unit, tone = "default", mono = true, className }: ReadoutProps) {
  const color = tone === "hazard" ? "text-hazard" : tone === "dim" ? "text-dim" : "text-phosphor";
  return (
    <div className={cn("flex items-baseline gap-1", className)}>
      <span className={cn("readout", mono ? "font-mono" : "font-sans font-black", color, "leading-none")}>
        {value}
      </span>
      {unit && <span className={cn("text-[0.65rem] font-mono uppercase tracking-wider", tone === "hazard" ? "text-hazard-muted" : "text-ghost")}>{unit}</span>}
    </div>
  );
}