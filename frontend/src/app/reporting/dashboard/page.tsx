import { Suspense } from "react";
import Link from "next/link";
import LiveDashboard from "@/components/live-dashboard";
// DashboardAutoOpen was removed in commit 27f0a7d ("refactor: remove unused
// dashboard-auto-open component") but the import here was missed — leaving it
// makes `npm run build` fail with "Module not found" on a cache-bust rebuild.
// If auto-open behaviour is needed again, re-create the component and re-add it.

function DashboardFallback() {
  return (
    <div className="min-h-screen bg-bg-primary p-6 text-text-secondary">
      Loading dashboard...
    </div>
  );
}

export default function AdminDashboard() {
  return (
    <div className="relative h-screen w-full overflow-hidden bg-bg-primary">
      <Suspense fallback={<DashboardFallback />}>
        <LiveDashboard />
      </Suspense>
    </div>
  );
}
