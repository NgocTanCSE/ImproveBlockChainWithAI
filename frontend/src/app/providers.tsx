"use client";

import { Suspense, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ToastProvider } from "@/lib/toast-context";
import { ErrorBoundary } from "@/components/error-boundary";
import GlobalAssistantWidget from "@/components/global-assistant-widget";

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30 * 1000,
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  return (
    <ErrorBoundary>
      <ToastProvider>
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            {children}
            <Suspense fallback={null}>
              <GlobalAssistantWidget />
            </Suspense>
          </TooltipProvider>
        </QueryClientProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
