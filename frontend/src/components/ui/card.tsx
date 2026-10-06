import * as React from "react";

import { cn } from "@/lib/utils";

const Card = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & {
    glow?: "cyan" | "red" | "green" | "purple" | "orange" | "none";
  }
>(({ className, glow = "none", ...props }, ref) => {
  const glowClasses = {
    cyan: "border-cyber-neon-cyan/20 hover:border-cyber-neon-cyan/20 hover:",
    red: "border-cyber-neon-red/20 hover:border-cyber-neon-red/20 hover:",
    green: "border-cyber-neon-green/20 hover:border-cyber-neon-green/20 hover:",
    purple: "border-cyber-neon-purple/20 hover:border-cyber-neon-purple/20 hover:",
    orange: "border-cyber-neon-orange/20 hover:border-cyber-neon-orange/20 hover:",
    none: "border-border-weak",
  };

  return (
    <div
      ref={ref}
      className={cn(
        "rounded-xl border border-border-weak bg-bg-panel text-text-primary shadow-panel transition-all",
        glowClasses[glow],
        className
      )}
      {...props}
    />
  );
});
Card.displayName = "Card";

const CardHeader = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("flex flex-col space-y-1.5 p-6", className)}
    {...props}
  />
));
CardHeader.displayName = "CardHeader";

const CardTitle = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, ...props }, ref) => (
  <h3
    ref={ref}
    className={cn(
      "text-xl font-semibold leading-none tracking-tight",
      className
    )}
    {...props}
  />
));
CardTitle.displayName = "CardTitle";

const CardDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <p
    ref={ref}
    className={cn("text-sm text-text-secondary", className)}
    {...props}
  />
));
CardDescription.displayName = "CardDescription";

const CardContent = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div ref={ref} className={cn("p-6 pt-0", className)} {...props} />
));
CardContent.displayName = "CardContent";

const CardFooter = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("flex items-center p-6 pt-0", className)}
    {...props}
  />
));
CardFooter.displayName = "CardFooter";

export { Card, CardHeader, CardFooter, CardTitle, CardDescription, CardContent };


