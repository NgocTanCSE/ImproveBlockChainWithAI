/**
 * Dashboard Platform layout.
 *
 * NOTE: intentionally does NOT gate on authentication (no `useAuth` guard).
 * The platform is reachable by its direct URL (`/dashboard-platform`)
 * without logging in — see frontend README. The role selector inside the
 * page filters which sections render. The global brutalist-CRT stylesheet
 * is already applied via the root layout.
 */

export const metadata = {
  title: "Admin Platform — Blockchain AI",
  description:
    "Real-time admin observation platform. Direct URL, no login required.",
};

export default function DashboardPlatformLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <section className="relative isolate min-h-screen bg-bg-primary font-mono">
      {/* subtle CRT scanline overlay (grid bg defined in globals.css) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.06]"
        style={{
          backgroundImage:
            "repeating-linear-gradient(0deg, #0a0a0a, #0a0a0a 1px, transparent 1px, transparent 4px)",
        }}
      />
      <div className="relative container mx-auto max-w-[1480px] px-4 py-8">
        {children}
      </div>
    </section>
  );
}
