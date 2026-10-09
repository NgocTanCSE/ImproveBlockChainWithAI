"use client";

import React, { useEffect } from "react";
import { cn } from "@/lib/utils";

export interface DashboardModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: React.ElementType;
  badge?: string;
  children: React.ReactNode;
  maxWidth?: string;
}

export function DashboardModal({
  isOpen,
  onClose,
  title,
  subtitle,
  icon: _Icon,
  badge,
  children,
  maxWidth = "w-[94vw] max-w-6xl",
}: DashboardModalProps) {
  // ESC key listener to dismiss modal
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  // Prevent background scroll while modal is active
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 md:p-6 bg-black/80 backdrop-blur-md transition-all duration-200 animate-in fade-in"
      onClick={onClose}
    >
      <div
        className={cn(
          "relative w-[94vw] max-w-6xl min-h-[580px] max-h-[88vh] bg-[#0c121e]/98 border border-border-weak/80 rounded-md shadow-2xl shadow-black/95 flex flex-col overflow-hidden text-text-primary transition-all duration-200 animate-in zoom-in-95",
          maxWidth
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header (Micro-Hardware Precision) */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-border-weak bg-bg-panel shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="min-w-0 flex items-center gap-2">
              <h3 className="text-sm font-bold text-text-primary tracking-tight truncate">
                {title}
              </h3>
              {badge && (
                <span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-[#171A21] text-emerald-300 border border-emerald-600/80 shrink-0">
                  {badge}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 ml-3">
            <span className="hidden sm:inline-block px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-semibold text-zinc-400 bg-zinc-900 border border-zinc-700">
              ESC
            </span>
            <button
              type="button"
              onClick={onClose}
              className="px-2 py-0.5 rounded-[2px] text-zinc-400 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 hover:border-zinc-500 active:translate-y-[1px] transition-all cursor-pointer text-xs font-mono font-bold"
              aria-label="Close modal"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-4">
          {children}
        </div>
      </div>
    </div>
  );
}

export default DashboardModal;
