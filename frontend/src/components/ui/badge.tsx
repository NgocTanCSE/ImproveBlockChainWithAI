import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/*
 * Phosphor tag — severity / status marker. Monochrome + hazard only.
 * API-compatible with the shadcn Badge.
 */

const badgeVariants = cva(
  "inline-flex items-center gap-1 px-1.5 py-0.5 font-mono font-semibold text-[11px] normal-case tracking-normal border shrink-0",
  {
    variants: {
      variant: {
        default: "tag-critical",
        secondary: "tag-high",
        outline: "tag-neutral",
        destructive: "tag-critical",
        critical: "tag-critical",
        high: "tag-high",
        medium: "tag-medium",
        low: "tag-low",
        safe: "tag-safe",
        info: "tag-info",
        live: "tag-live",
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
    <div className={cn(badgeVariants({ variant, className }))} {...props} />
  );
}

export { Badge, badgeVariants };