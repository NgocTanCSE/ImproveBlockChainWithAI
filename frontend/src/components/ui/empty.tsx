import * as React from "react";
import { cn } from "@/lib/utils";

/*
 * EMPTY — framed empty state inside a zone.
 */

export function Empty({ message, action }: { message: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
      <p className="font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost max-w-xs">{message}</p>
      {action && <div>{action}</div>}
    </div>
  );
}