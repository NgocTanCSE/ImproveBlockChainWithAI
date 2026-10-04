"use client";

import { ReactNode, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard, Shield, Wallet, Gavel, BarChart3, FileText, LogOut,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { cn } from "@/lib/utils";

const navItems = [
  { href: "/reporting/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/reporting/diagnostics", label: "Diagnostics", icon: Shield },
  { href: "/reporting/tracking", label: "Tracking", icon: Wallet },
  { href: "/reporting/history", label: "History", icon: BarChart3 },
  { href: "/reporting/organizations", label: "Organizations", icon: Gavel },
  { href: "/reporting/reports", label: "Reports", icon: FileText },
];

export default function AdminLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const linkClass = (active: boolean) =>
    active
      ? "bg-accent-green text-bg-primary"
      : "text-text-secondary hover:bg-bg-elevated hover:text-accent-green";

  return (
    <div className="min-h-screen bg-bg-primary text-text-primary font-sans">
      {/* Subtle terminal grid background */}
      <div className="absolute inset-0 opacity-[0.03] [background-image:linear-gradient(rgba(234,234,238,0.02)_1px,transparent_1px),linear-gradient(90deg,rgba(234,234,238,0.02)_1px,transparent_1px)] [background-size:72px_72px]" />

      {/* Clean premium header strip */}
      <header className="relative border-b border-border-weak bg-bg-panel px-4 h-14 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center bg-bg-elevated">
            <Shield className="h-4 w-4 text-text-primary" />
          </div>
          <div>
            <h1 className="text-sm font-black text-text-primary">Operations Console</h1>
            <p className="text-[10px] uppercase text-text-muted">Security Intelligence Reporting</p>
          </div>
        </div>
        {user && (
          <div className="flex items-center gap-3 border-l border-border-weak pl-3">
            <span className="text-xs text-text-secondary">
              {user.username} / {user.email}
            </span>
            <span className="text-xs text-text-muted">//</span>
            <button
              onClick={logout}
              className={cn(
                "inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-black",
                "text-accent-red hover:bg-bg-elevated rounded transition-colors",
              )}
            >
              <LogOut className="h-3 w-3" />
              Logout
            </button>
          </div>
        )}
      </header>

      <div className="relative grid xl:grid-cols-[240px_1fr] gap-0 pt-4 px-4 pb-8">
        {/* Premium sidebar */}
        <aside className="xl:sticky xl:top-14 xl:h-[calc(100dvh-56px)] overflow-y-auto">
          <nav className="flex flex-col gap-1">
            {navItems.map((item) => {
              const isActive = pathname === item.href || pathname.startsWith(item.href + "/");
              return (
                <Link key={item.href} href={item.href}>
                  <div
                    className={cn(
                      "flex items-center gap-3 px-3 py-2 text-xs font-black cursor-pointer transition-colors",
                      linkClass(isActive),
                    )}
                  >
                    <item.icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </div>
                </Link>
              );
            })}
          </nav>
        </aside>

        {/* Content surface */}
        <main className="min-h-[600px]">
          <div className="p-1">{children}</div>
        </main>
      </div>
    </div>
  );
}
