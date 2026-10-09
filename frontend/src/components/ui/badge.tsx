import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-[2px] px-1.5 py-0.5 text-[9px] font-mono font-bold uppercase tracking-wider transition-colors focus:outline-none shrink-0",
  {
    variants: {
      variant: {
        default: "bg-bg-panel text-text-secondary",
        secondary: "bg-bg-panel text-text-secondary",
        /* CRITICAL = subtle Safety-Orange pill (per spec:
           bg rgba(255,59,0,.12) · text #FF3B00 · border rgba(255,59,0,.25) ) */
        destructive:
          "bg-[rgba(255,59,0,0.12)] text-[#FF3B00] border border-[rgba(255,59,0,0.25)]",
        success: "bg-bg-panel text-text-secondary",
        warning: "bg-bg-panel text-text-secondary",
        info: "bg-bg-panel text-text-secondary",
        outline: "text-text-primary border border-border-warm",
        // Risk level badges
        critical:
          "bg-[rgba(255,59,0,0.12)] text-[#FF3B00] border border-[rgba(255,59,0,0.25)]",
        high: "bg-bg-panel text-text-secondary",
        medium: "bg-bg-panel text-text-secondary",
        low: "bg-bg-panel text-text-secondary",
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


