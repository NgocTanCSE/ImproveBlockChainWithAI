import { Suspense } from "react";
import Link from "next/link";
import LiveDashboard from "@/components/live-dashboard";

function DashboardFallback() {
  return (
    <div className="min-h-screen bg-bg-primary p-6 text-text-secondary">
      Loading dashboard...
    </div>
  );
}

export default function AdminDashboard() {
  return (
    <Suspense fallback={<DashboardFallback />}>
      <LiveDashboard />
    </Suspense>
  );
}
