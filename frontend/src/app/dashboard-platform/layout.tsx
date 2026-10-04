/**
 * Dashboard Platform layout.
 *
 * NOTE: intentionally does NOT gate on authentication (no `useAuth` guard).
 * The platform is reachable by its direct URL (`/dashboard-platform`)
 * without logging in. The role selector inside the page filters which
 * sections render. The global premium dark theme is applied via the root
 * layout (globals.css + styles/exchange.css).
 */
import { Metadata } from "next";

export const metadata: Metadata = {
  title: "Observation Platform - Blockchain AI",
  description:
    "Real-time admin observation platform. Direct URL, no login required.",
};

export default function DashboardPlatformLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <section className="min-h-[calc(100dvh-4rem)] bg-bg-primary font-mono">
      <div className="container mx-auto max-w-[1480px] px-4 py-8">
        {children}
      </div>
    </section>
  );
}
