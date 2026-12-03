"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";

type ToastTone = "success" | "error" | "info" | "warning";

type ToastItem = {
  id: string;
  message: string;
  tone: ToastTone;
};

type ToastContextValue = {
  notify: (message: string, tone?: ToastTone) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

function createToastId(fallbackCounter: number): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `toast-${Date.now().toString(36)}-${fallbackCounter.toString(36)}`
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const toastCounter = useRef(0);

  const notify = useCallback((message: string, tone: ToastTone = "info") => {
    toastCounter.current += 1;
    const id = createToastId(toastCounter.current);
    setItems((prev) => [...prev, { id, message, tone }]);
    window.setTimeout(() => {
      setItems((prev) => prev.filter((item) => item.id !== id));
    }, 3200);
  }, []);

  const value = useMemo<ToastContextValue>(() => ({ notify }), [notify]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed right-4 top-4 z-[90] flex w-[min(92vw,380px)] flex-col gap-2">
        {items.map((item) => (
          <div
            key={item.id}
            className={[
              "pointer-events-auto flex items-start gap-2 border-l-2 px-3 py-2 text-[12.5px] leading-relaxed",
              item.tone === "success"
                ? "border-l-phosphor border-frame bg-deck text-phosphor"
                : item.tone === "error"
                  ? "border-l-hazard border-hazard-hair bg-hazard-glass text-hazard"
                  : item.tone === "warning"
                    ? "border-l-hazard border-hazard-hair bg-deck text-hazard"
                    : "border-l-dim border-frame bg-deck text-dim",
            ].join(" ")}
          >
            {item.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used within ToastProvider");
  }
  return context;
}
