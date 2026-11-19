"use client";

import * as React from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./dialog";

/*
 * DETAIL DIALOG — inline content popup.
 * Keeps the user on the current screen instead of navigating to a route.
 * Monochrome / hazard only, 0-radius, no shadow.
 */

export function DetailDialog({
  open,
  onClose,
  title,
  subtitle,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-w-2xl border-hair bg-panel p-5 text-phosphor">
        <DialogHeader>
          <DialogTitle className="font-mono text-[0.8rem] font-bold uppercase tracking-[0.08em] text-phosphor">
            {title}
          </DialogTitle>
          {subtitle ? (
            <DialogDescription className="font-mono text-[0.65rem] uppercase tracking-[0.06em] text-ghost">
              {subtitle}
            </DialogDescription>
          ) : null}
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto font-mono text-[0.7rem] text-dim">
          {children}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function DetailRow({ label, value, hazard }: { label: React.ReactNode; value: React.ReactNode; hazard?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-hair py-1.5 last:border-b-0">
      <span className="shrink-0 uppercase tracking-[0.06em] text-ghost">{label}</span>
      <span className={hazard ? "text-right text-hazard break-all" : "text-right text-phosphor break-all"}>{value}</span>
    </div>
  );
}