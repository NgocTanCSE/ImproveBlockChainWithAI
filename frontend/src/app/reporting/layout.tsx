"use client";

import { ReactNode, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard, Shield, Wallet, Gavel, BarChart3, FileText, Settings,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";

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

  return (
    <div className="min-h-screen bg-bg-primary text-text-primary font-mono">
      <div className="absolute inset-0 opacity-[0.03] [background-image:linear-gradient(rgba(234,234,238,0.02)_1px,transparent_1px),linear-gradient(90deg,rgba(234,234,238,0.02)_1px,transparent_1px)] [background-size:72px_72px]" />

      {/* Header bar — bruttalist */}
      <header className="panel-thick mb-4 flex items-center justify-between" data-label="[ ADMIN OPERATIONS CENTER ]">
        <div className="flex items-center gap-4">
          <div className="flex h-10 w-10 items-center justify-center border-2 border-border-warm bg-bg-elevated">
            <Shield className="h-6 w-6 text-text-primary" />
          </div>
          <div>
            <h1 className="text-lg font-black uppercase tracking-tighter text-text-primary">
              Operations Console
            </h1>
            <p className="text-xs text-text-muted">Role-Based Security Intelligence</p>
          </div>
        </div>
        {user && (
          <div className="flex items-center gap-4 border-l-2 border-border-weak pl-4">
            <span className="text-xs text-text-secondary">
              [ {user.username} {" // "} {user.email} ]
            </span>
            <button
              onClick={logout}
              className="btn btn-sm btn-secondary"
            >
              LOGOUT
            </button>
          </div>
        )}
      </header>

      <div className="grid xl:grid-cols-[240px_1fr] gap-4 px-4 pb-8">
        {/* Sidebar */}
        <aside className="panel-thick" data-label="[ NAVIGATION ]">
          <nav className="flex flex-col gap-1">
            {navItems.map((item) => {
              const isActive = pathname === item.href || pathname.startsWith(item.href + "/");
              return (
                <Link key={item.href} href={item.href}>
                  <div
                    className={`flex items-center gap-3 px-3 py-2.5 border-2 text-xs font-black uppercase tracking-wider transition-all cursor-pointer ${
                      isActive
                        ? "border-accent-red bg-accent-red text-bg-primary"
                        : "border-border-weak text-text-secondary hover:border-accent-green hover:text-accent-green"
                    }`}
                  >
                    <item.icon className="h-4 w-4" />
                    {!sidebarCollapsed && <span>{item.label}</span>}
                  </div>
                </Link>
              );
            })}
          </nav>
        </aside>

        <main className="panel-thick min-h-[600px]" data-label="[ CONTENT ]">
          <div className="p-2">{children}</div>
        </main>
      </div>
    </div>
  );
}
