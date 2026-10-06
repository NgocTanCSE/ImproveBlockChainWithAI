import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors focus:outline-none",
  {
    variants: {
      variant: {
        default:
          "bg-accent-cyan/10 text-accent-cyan border border-accent-cyan/25",
        secondary:
          "bg-bg-elevated text-text-secondary border border-border-weak",
        destructive:
          "bg-accent-red/10 text-accent-red border border-accent-red/30",
        success:
          "bg-accent-green/10 text-accent-green border border-accent-green/25",
        warning:
          "bg-amber-500/10 text-amber-400 border border-amber-500/25",
        info:
          "bg-sky-500/10 text-sky-400 border border-sky-500/25",
        outline: "text-text-primary border border-border-weak",
        // Risk level badges
        critical:
          "bg-accent-red/15 text-accent-red border border-accent-red/30 shadow-glow-red animate-pulse",
        high:
          "bg-amber-500/15 text-amber-400 border border-amber-500/30",
        medium:
          "bg-yellow-500/15 text-yellow-400 border border-yellow-500/30",
        low:
          "bg-accent-green/15 text-accent-green border border-accent-green/30",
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


