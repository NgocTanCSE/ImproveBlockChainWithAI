"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/lib/auth-context";
import { ToastProvider } from "@/lib/toast-context";
import { ErrorBoundary } from "@/components/error-boundary";
import GlobalAssistantWidget from "@/components/global-assistant-widget";
import { cn } from "@/lib/utils";

const NAV: { href: string; label: string }[] = [
  { href: "/trade", label: "TRADE" },
  { href: "/stress", label: "STRESS TEST" },
  { href: "/dashboard-platform", label: "PLATFORM" },
  { href: "/reporting/dashboard", label: "REPORTING" },
  { href: "/login", label: "LOGIN" },
];

function TopNav() {
  const pathname = usePathname();
  return (
    <nav className="fixed inset-x-0 top-0 z-40 h-11 border-b-4 border-accent-red bg-bg-panel font-mono text-[0.65rem] uppercase tracking-wider">
      <div className="container mx-auto flex h-full max-w-[1480px] items-center gap-1 px-4">
        {NAV.map((n) => {
          const active = pathname === n.href || pathname.startsWith(n.href + "/");
          return (
            <Link
              key={n.href}
              href={n.href}
              className={cn(
                "flex h-9 items-center border-2 border-transparent px-2 whitespace-nowrap transition-all",
                "text-text-secondary hover:border-accent-green hover:text-accent-green",
                active && "border-b-2 border-accent-green bg-bg-elevated text-accent-green",
              )}
            >
              {n.label}
            </Link>
          );
        });
        <span className="ml-auto text-[0.6rem] text-text-muted">
          [ BRUTALIST-CRT // DIRECT URLs OK ]
        </span>
      </div>
    </nav>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30 * 1000, // 30 seconds
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  return (
    <ErrorBoundary>
      <ToastProvider>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <TooltipProvider>
              <TopNav />
              <div className="pt-12">
                {children}
                <Suspense fallback={null}>
                  <GlobalAssistantWidget />
                </Suspense>
              </div>
            </TooltipProvider>
          </AuthProvider>
        </QueryClientProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}


