"use client";

import { ReactNode, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard, ArrowLeftRight, Clock, Wallet, User,
  Shield, TestTube,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";

const navItems = [
  { href: "/user/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/user/exchange", label: "Giao Dịch", icon: ArrowLeftRight },
  { href: "/user/transactions", label: "Lịch Sử", icon: Clock },
  { href: "/user/wallet", label: "Ví", icon: Wallet },
  { href: "/user/profile", label: "Hồ Sơ", icon: User },
];

export default function UserLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  return (
    <div className="min-h-screen bg-bg-primary text-text-primary font-mono">
      <div className="absolute inset-0 opacity-[0.03] [background-image:linear-gradient(rgba(234,234,238,0.02)_1px,transparent_1px),linear-gradient(90deg,rgba(234,234,238,0.02)_1px,transparent_1px)] [background-size:72px_72px]" />

      {/* Header bar */}
      <header className="panel-thick mb-4 flex items-center justify-between" data-label="[ USER PORTAL ]">
        <div className="flex items-center gap-4">
          <div className="flex h-10 w-10 items-center justify-center border-2 border-border-warm bg-bg-elevated">
            <Shield className="h-6 w-6 text-text-primary" />
          </div>
          <div>
            <h1 className="text-lg font-black uppercase tracking-tighter text-text-primary">
              SentinelWallet
            </h1>
            <p className="text-xs text-text-muted">User Operations</p>
          </div>
        </div>
        {user && (
          <div className="flex items-center gap-4 border-l-2 border-border-weak pl-4">
            <span className="text-xs text-text-secondary">
              [ {user.username || "testuser"} {" // "} {user.email || "test@sentinel.io"} ]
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

      <div className="grid md:grid-cols-[220px_1fr] gap-4 px-4 pb-8">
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
                        ? "border-accent-green bg-bg-elevated text-text-primary"
                        : "border-border-weak text-text-secondary hover:border-accent-red hover:text-accent-red"
                    }`}
                  >
                    <item.icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </div>
                </Link>
              );
            })}
          </nav>

          <div className="mt-4 border-t-2 border-border-weak pt-2">
            <Link href="/mock-app/test-env">
              <div className="flex items-center gap-3 px-3 py-2.5 border-2 border-border-weak text-xs font-black uppercase tracking-wider text-text-secondary hover:border-accent-red hover:text-accent-red cursor-pointer transition-all">
                <TestTube className="h-4 w-4" />
                Test Environment
              </div>
            </Link>
          </div>
        </aside>

        <main className="panel-thick min-h-[600px]" data-label="[ CONTENT ]">
          <div className="p-2">{children}</div>
        </main>
      </div>
    </div>
  );
}
