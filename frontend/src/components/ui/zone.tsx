import * as React from "react";
import { cn } from "@/lib/utils";

/*
 * ZONE — the ONLY container primitive in Sentinel.
 * A 1px-framed compartment with an ASCII label tab, 0-radius,
 * no shadow, no elevation. Every screen is built out of zones.
 *
 * Usage:
 *   <Zone label="ALERT QUEUE" meta={<Badge variant="live" />}>
 *     <ZoneBody>...</ZoneBody>
 *   </Zone>
 *
 * `header` replaces the whole label bar. `framed` drops the `[ LABEL ]`
 * brackets (used for nested zones).
 */

type ZoneProps = {
  label?: string;
  meta?: React.ReactNode;
  header?: React.ReactNode;   // full override of the label bar
  framed?: boolean;
  className?: string;
  children: React.ReactNode;
};

export function Zone({ label, meta, header, framed = true, className, children }: ZoneProps) {
  return (
    <div className={cn("zone rounded-none", className)} data-framed={framed}>
      {header !== undefined ? (
        <div className="zone-head">{header}</div>
      ) : label ? (
        <div className="zone-head">
          <span className="zone-label">
            {label}
            {meta && <span className="opacity-70">{meta}</span>}
          </span>
        </div>
      ) : null}
      {children}
    </div>
  );
}

export function ZoneBody({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("zone-body min-h-0", className)}>{children}</div>;
}
ZoneBody.displayName = "ZoneBody";

/* Zone.Grid — one divided strip (KPI ribbon, metrics). */
export function ZoneGrid({ cols = 6, className, children }: { cols?: number; className?: string; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        "kpi-strip",
        { "grid-cols-2": cols === 2, "grid-cols-3": cols === 3, "grid-cols-4": cols === 4, "grid-cols-5": cols === 5, "grid-cols-6": cols === 6 },
        className
      )}
    >
      {children}
    </div>
  );
}

/* Zone.Cell — one tile inside a ZoneGrid. Padding comes from the cell
   content primitive so there is only one inset. */
export function ZoneCell({ span = 1, className, children }: { span?: number; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("min-h-0 min-w-0", span !== 1 && `col-span-${span}`, className)}>
      {children}
    </div>
  );
}