import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-xs font-semibold transition-all duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-green/40 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-accent-green text-bg-primary hover:bg-accent-green-hover font-bold shadow-glow-green",
        destructive:
          "bg-accent-red text-white hover:bg-accent-red-dark shadow-glow-red",
        outline:
          "border border-border-weak bg-transparent hover:bg-white/[0.04] hover:border-border-warm text-text-primary",
        secondary:
          "bg-bg-elevated text-text-primary hover:bg-white/[0.06] border border-border-weak",
        ghost:
          "hover:bg-white/[0.04] hover:text-text-primary text-text-secondary",
        link: "text-accent-green underline-offset-4 hover:underline",
        neon:
          "bg-white/[0.04] border border-border-warm text-text-primary hover:bg-white/[0.08]",
        "neon-red":
          "bg-accent-red/10 border border-accent-red/30 text-accent-red hover:bg-accent-red/20 shadow-glow-red",
        "neon-green":
          "bg-accent-green/10 border border-accent-green/30 text-accent-green hover:bg-accent-green/20 shadow-glow-green",
      },
      size: {
        default: "h-9 px-4 py-2",
        sm: "h-8 rounded px-3 text-xs",
        lg: "h-10 rounded-lg px-6",
        icon: "h-9 w-9",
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


