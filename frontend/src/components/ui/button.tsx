"use client";

import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/*
 * Mechanical button — 0 radius, uppercase mono, tactile press.
 * API-compatible with the shadcn Button (variant / size / asChild).
 */

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap font-sans font-semibold normal-case tracking-normal transition-all active:translate-y-[1px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-hazard/40 disabled:pointer-events-none disabled:opacity-35 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "btn-primary border border-hazard-dim",
        destructive:
          "btn-hazard border border-hazard-hair",
        outline:
          "btn-ghost border border-frame hover:border-frame/60",
        secondary:
          "btn-ghost border border-frame/60",
        ghost:
          "btn-ghost border border-transparent",
        link:
          "text-hazard underline-offset-4 hover:underline bg-transparent border border-transparent",
        neon:
          "btn-ghost border border-frame text-dim hover:text-phosphor",
        "neon-red":
          "btn-ghost border border-frame text-hazard hover:bg-hazard-glass",
        "neon-green":
          "btn-ghost border border-frame text-dim hover:text-phosphor",
      },
      size: {
        default: "btn-md",
        sm: "btn-sm",
        lg: "btn-lg",
        icon: "btn-md aspect-square",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
  VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };