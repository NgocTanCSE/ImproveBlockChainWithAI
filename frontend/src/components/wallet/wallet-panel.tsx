import * as React from "react";

import { cn } from "@/lib/utils";

/*
 * Wallet workbench primitives.
 * A calmer panel than the dashboard Zone: a readable sentence-case title,
 * optional actions on the right, and a generous body. 0 radius, no shadows.
 */

type WalletPanelProps = {
  title: string;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
};

export function WalletPanel({
  title,
  meta,
  actions,
  className,
  bodyClassName,
  children,
}: WalletPanelProps) {
  return (
    <section className={cn("wallet-panel", className)}>
      <header className="wallet-panel-head">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="wallet-panel-title">{title}</h2>
          {meta ? <div className="wallet-meta">{meta}</div> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </header>
      <div className={cn("wallet-panel-body", bodyClassName)}>{children}</div>
    </section>
  );
}

export function WalletStat({
  label,
  value,
  unit,
  tone = "default",
  className,
}: {
  label: string;
  value: React.ReactNode;
  unit?: string;
  tone?: "default" | "hazard" | "dim";
  className?: string;
}) {
  return (
    <div className={cn("wallet-card px-3.5 py-3", className)}>
      <p className="wallet-label">{label}</p>
      <p
        className={cn(
          "mt-1.5 font-mono text-[15px] font-semibold leading-none tracking-[-0.02em]",
          tone === "hazard" ? "text-hazard" : tone === "dim" ? "text-dim" : "text-phosphor",
        )}
      >
        {value}
        {unit ? <span className="ml-1 font-sans text-[11px] font-normal text-ghost">{unit}</span> : null}
      </p>
    </div>
  );
}