import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors focus:outline-none",
  {
    variants: {
      variant: {
        default:
          "bg-accent-cyan/10 text-accent-cyan",
        secondary:
          "bg-bg-elevated text-text-secondary",
        destructive:
          "bg-accent-red/10 text-accent-red",
        success:
          "bg-accent-green/10 text-accent-green",
        warning:
          "bg-amber-500/10 text-amber-400",
        info:
          "bg-sky-500/10 text-sky-400",
        outline: "text-text-primary",
        // Risk level badges
        critical:
          "bg-accent-red/15 text-accent-red shadow-glow-red animate-pulse",
        high:
          "bg-amber-500/15 text-amber-400",
        medium:
          "bg-yellow-500/15 text-yellow-400",
        low:
          "bg-accent-green/15 text-accent-green",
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


