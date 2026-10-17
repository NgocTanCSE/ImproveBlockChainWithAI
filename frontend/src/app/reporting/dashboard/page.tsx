import { Suspense } from "react";
import Link from "next/link";
import LiveDashboard from "@/components/live-dashboard";
import DashboardAutoOpen from "@/components/dashboard-auto-open";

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
      <DashboardAutoOpen />
      <Suspense fallback={<DashboardFallback />}>
        <LiveDashboard />
      </Suspense>
    </div>
  );
}
