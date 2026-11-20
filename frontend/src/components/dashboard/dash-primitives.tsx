import * as React from "react";

import { cn } from "@/lib/utils";

/*
 * Console dashboard primitives.
 *
 * One frame per surface. A panel is a 1px frame with an optional header
 * (only when it carries a toolbar or meta); KPI cells live inside a
 * single divided strip instead of being separate bordered cards.
 */

type PanelProps = {
  title?: string;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  toolbar?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  headerClassName?: string;
  padded?: boolean;
  children: React.ReactNode;
};

export function Panel({
  title,
  meta,
  actions,
  toolbar,
  footer,
  className,
  bodyClassName,
  headerClassName,
  padded = true,
  children,
}: PanelProps) {
  const hasHeader = Boolean(title || actions);
  return (
    <section className={cn("dash-panel", className)}>
      {hasHeader ? (
        <header className={cn("dash-panel-head", headerClassName)}>
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            {title ? <h2 className="dash-panel-title">{title}</h2> : null}
            {meta ? <span className="dash-panel-meta">{meta}</span> : null}
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}
      {toolbar ? <div className="dash-toolbar">{toolbar}</div> : null}
      <div className={cn("dash-panel-body", padded && "dash-panel-pad", bodyClassName)}>{children}</div>
      {footer ? <div className="dash-panel-footer">{footer}</div> : null}
    </section>
  );
}

/* Backwards-compatible alias used by the overview. */
export const DashPanel = Panel;

export function KpiStrip({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("kpi-strip grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6", className)}>{children}</div>;
}

export function KpiCell({
  label,
  value,
  unit,
  hint,
  tone = "default",
  className,
}: {
  label: string;
  value: React.ReactNode;
  unit?: string;
  hint?: string;
  tone?: "default" | "hazard" | "dim";
  className?: string;
}) {
  return (
    <div className={cn("kpi-cell", className)}>
      <span className="kpi-label">{label}</span>
      <span
        className={cn(
          "kpi-value",
          tone === "hazard" ? "text-hazard" : tone === "dim" ? "text-dim" : "text-phosphor",
        )}
      >
        {value}
        {unit ? <span className="kpi-unit">{unit}</span> : null}
      </span>
      {hint ? <span className="kpi-hint">{hint}</span> : null}
    </div>
  );
}

/* Backwards-compatible alias. */
export const DashStat = KpiCell;

export function SkeletonRows({
  rows = 6,
  className,
  table = false,
}: {
  rows?: number;
  className?: string;
  /** Match the 38px header + 45px row rhythm of a data table. */
  table?: boolean;
}) {
  if (table) {
    return (
      <div className={cn("flex flex-col", className)} aria-hidden="true">
        <span className="skeleton h-[38px] w-full border-b border-canvas" />
        {Array.from({ length: rows }).map((_, index) => (
          <span key={index} className="skeleton h-[45px] w-full border-b border-canvas last:border-b-0" />
        ))}
      </div>
    );
  }

  return (
    <div className={cn("flex flex-col gap-2 p-4", className)} aria-hidden="true">
      {Array.from({ length: rows }).map((_, index) => (
        <span key={index} className="skeleton h-9 w-full" />
      ))}
    </div>
  );
}