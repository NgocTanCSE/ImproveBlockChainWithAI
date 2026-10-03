import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-none text-sm font-medium ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-bg-primary text-bg-primary hover:bg-bg-primary ",
        destructive:
          "bg-bg-elevated text-text-primary hover:bg-bg-elevated ",
        outline:
          "border border-border-weak bg-transparent hover:bg-bg-elevated hover:border-border-weak hover:text-text-primary",
        secondary:
          "bg-bg-elevated text-text-primary hover:bg-bg-elevated border border-border-weak",
        ghost:
          "hover:bg-bg-elevated hover:text-text-primary",
        link: "text-text-primary underline-offset-4 hover:underline",
        neon:
          "bg-transparent border-2 border-border-warm text-text-primary   transition-none",
        "neon-red":
          "bg-transparent border-2 border-border-weak text-text-muted   transition-none",
        "neon-green":
          "bg-transparent border-2 border-border-warm text-text-primary   transition-none",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 rounded-none px-3",
        lg: "h-11 rounded-none px-8",
        icon: "h-10 w-10",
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


