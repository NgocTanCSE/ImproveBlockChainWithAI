import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-[2px] px-1.5 py-0.5 text-[9px] font-mono font-bold uppercase tracking-wider transition-colors focus:outline-none shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-zinc-900 text-zinc-300 border border-zinc-700",
        secondary:
          "bg-zinc-900 text-text-secondary border border-zinc-700",
        destructive:
          "bg-red-600 text-white border border-red-500",
        success:
          "bg-[#0a1e16] text-emerald-300 border border-emerald-600/80",
        warning:
          "bg-[#221508] text-amber-300 border border-amber-600/90",
        info:
          "bg-[#0a1424] text-sky-300 border border-sky-600/80",
        outline: "text-text-primary border border-border-weak",
        // Risk level badges
        critical:
          "bg-red-600 text-white border border-red-500",
        high:
          "bg-[#221508] text-amber-300 border border-amber-600/90",
        medium:
          "bg-[#0a1e16] text-emerald-300 border border-emerald-600/80",
        low:
          "bg-zinc-900 text-zinc-400 border border-zinc-700",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
  VariantProps<typeof badgeVariants> { }

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };


