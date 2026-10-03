import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-none border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-cyber-neon-cyan/15 text-cyber-neon-cyan border-cyber-neon-cyan/20",
        secondary:
          "border-transparent bg-bg-elevated text-text-secondary border-border-weak",
        destructive:
          "border-transparent bg-cyber-neon-red/15 text-cyber-neon-red border-cyber-neon-red/20",
        success:
          "border-transparent bg-cyber-neon-green/15 text-cyber-neon-green border-cyber-neon-green/20",
        warning:
          "border-transparent bg-cyber-neon-orange/15 text-cyber-neon-orange border-cyber-neon-orange/20",
        info:
          "border-transparent bg-cyber-neon-blue/15 text-cyber-neon-blue border-cyber-neon-blue/20",
        outline: "text-text-primary border-border-weak",
        // Risk level badges
        critical:
          "border-transparent bg-cyber-neon-red/15 text-cyber-neon-red border-cyber-neon-red/20 animate-pulse",
        high:
          "border-transparent bg-cyber-neon-orange/15 text-cyber-neon-orange border-cyber-neon-orange/20",
        medium:
          "border-transparent bg-cyber-neon-yellow/15 text-cyber-neon-yellow border-cyber-neon-yellow/20",
        low:
          "border-transparent bg-cyber-neon-green/15 text-cyber-neon-green border-cyber-neon-green/20",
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


