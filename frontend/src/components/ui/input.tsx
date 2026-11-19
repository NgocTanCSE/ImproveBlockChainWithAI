import * as React from "react";
import { cn } from "@/lib/utils";

/*
 * Terminal input — mono, 0 radius, hazard focus ring.
 * API-compatible with the shadcn Input.
 */

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> { }

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "terminal-input w-full disabled:opacity-35 disabled:cursor-not-allowed",
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Input.displayName = "Input";

export { Input };