"use client";

import { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard, ArrowLeftRight, Clock, Wallet, User, Shield,
} from "lucide-react";
import { cn } from "@/lib/utils";
import GlobalAssistantWidget from "@/components/global-assistant-widget";

const navItems = [
  { href: "/user/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/user/exchange", label: "Giao Dịch", icon: ArrowLeftRight },
  { href: "/user/transactions", label: "Lịch Sử", icon: Clock },
  { href: "/user/wallet", label: "Ví", icon: Wallet },
  { href: "/user/profile", label: "Hồ Sơ", icon: User },
];

export default function UserLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  const linkClass = (active: boolean) =>
    active
      ? "bg-hazard-glass text-canvas"
      : "text-dim hover:bg-elev hover:text-hazard";

  return (
    <div className="min-h-[100dvh] bg-canvas text-phosphor font-sans">
      <div className="flex h-[100dvh]">
        <aside className="w-[232px] shrink-0 border-r border-hair bg-panel p-4 flex flex-col">
          <div className="flex items-center gap-3 mb-6 pb-4 border-b border-hair">
            <div className="flex h-9 w-9 items-center justify-center bg-elev">
              <Shield className="h-5 w-5 text-phosphor" />
            </div>
            <div>
              <h1 className="font-black text-phosphor">SentinelWallet</h1>
              <p className="text-[10px] uppercase text-ghost">User Operations</p>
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
        </aside>

        <main className="flex-1 overflow-y-auto p-6">
          {children}
        </main>
      </div>

      <GlobalAssistantWidget />
    </div>
  );
}
