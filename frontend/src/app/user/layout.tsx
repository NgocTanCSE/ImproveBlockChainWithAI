"use client";

import { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard, ArrowLeftRight, Clock, Wallet, User, Shield,
  TestTube, LogOut,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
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

  const linkClass = (active: boolean) =>
    active
      ? "bg-accent-green text-bg-primary"
      : "text-text-secondary hover:bg-bg-elevated hover:text-accent-green";

  return (
    <div className="min-h-[100dvh] bg-bg-primary text-text-primary font-sans">
      <div className="flex h-[100dvh]">
        {/* Premium terminal sidebar */}
        <aside className="w-[232px] shrink-0 border-r border-border-weak bg-bg-panel p-4 flex flex-col">
          <div className="flex items-center gap-3 mb-6 pb-4 border-b border-border-weak">
            <div className="flex h-9 w-9 items-center justify-center bg-bg-elevated">
              <Shield className="h-5 w-5 text-text-primary" />
            </div>
            <div>
              <h1 className="font-black text-text-primary">SentinelWallet</h1>
              <p className="text-[10px] uppercase text-text-muted">User Operations</p>
            </div>
          </div>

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

          <div className="mt-auto border-t border-border-weak pt-3">
            <Link href="/mock-app/test-env">
              <div className="flex items-center gap-3 px-3 py-2 text-xs font-black text-text-secondary hover:bg-bg-elevated hover:text-accent-green cursor-pointer transition-colors">
                <TestTube className="h-4 w-4" />
                Test Environment
              </div>
            </Link>
            {user && (
              <button
                onClick={logout}
                className="w-full flex items-center gap-3 px-3 py-2 mt-1 text-xs font-black text-text-secondary hover:bg-bg-elevated hover:text-accent-red cursor-pointer transition-colors"
              >
                <LogOut className="h-4 w-4" />
                Logout
              </button>
            )}
          </div>
        </aside>

        <main className="flex-1 overflow-y-auto p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
