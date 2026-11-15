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
          "bg-accent-green text-bg-primary hover:bg-accent-green-hover font-bold border border-emerald-400/40",
        destructive:
          "bg-red-600 text-[#F0F3F6] hover:bg-red-700 border border-red-500",
        outline:
          "border border-border-weak bg-transparent hover:bg-white/[0.04] hover:border-border-warm text-text-primary",
        secondary:
          "bg-zinc-900 text-zinc-300 hover:text-[#F0F3F6] hover:border-zinc-500 border border-zinc-700",
        ghost:
          "hover:bg-white/[0.04] hover:text-text-primary text-text-secondary",
        link: "text-accent-green underline-offset-4 hover:underline",
        neon:
          "bg-zinc-900 border border-zinc-700 text-zinc-300 hover:text-[#F0F3F6] hover:border-zinc-500",
        "neon-red":
          "bg-zinc-900 text-rose-300 hover:text-[#F0F3F6] hover:bg-rose-950/60 border border-rose-800/80 hover:border-rose-500",
        "neon-green":
          "bg-zinc-900 text-emerald-300 hover:text-[#F0F3F6] hover:bg-emerald-950/60 border border-emerald-800/80 hover:border-emerald-500",
      },
      size: {
        default: "h-8 px-3 py-1.5 rounded-[2px]",
        sm: "h-7 rounded-[2px] px-2.5 text-xs",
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


