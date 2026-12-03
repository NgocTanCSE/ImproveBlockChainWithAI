"use client";

import { ReactNode, useCallback } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  ArrowLeftRight,
  Clock,
  History,
  Wallet,
  Upload,
  KeyRound,
  User,
  Shield,
} from "lucide-react";
import { cn } from "@/lib/utils";
import GlobalAssistantWidget from "@/components/global-assistant-widget";

const navItems = [
  { href: "/user/dashboard", label: "Cockpit", icon: LayoutDashboard },
  { href: "/user/exchange", label: "Exchange", icon: ArrowLeftRight },
  { href: "/user/transactions", label: "Transactions", icon: Clock },
  { href: "/user/history", label: "History", icon: History },
  { href: "/user/wallet", label: "Wallet", icon: Wallet },
  { href: "/user/batch", label: "Batch Ingest", icon: Upload },
  { href: "/user/api", label: "API Access", icon: KeyRound },
  { href: "/user/profile", label: "Profile", icon: User },
];

export default function UserLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();

  const onLogout = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Best effort: still leave the authenticated area.
    }
    router.replace("/login");
  }, [router]);

  return (
    <div className="min-h-[100dvh] bg-canvas text-phosphor font-sans">
      <div className="flex h-[100dvh]">
        <aside className="flex w-[var(--sidebar-w)] shrink-0 flex-col border-r border-frame bg-panel">
          <div className="flex items-center gap-2.5 border-b border-frame px-3 py-3">
            <div className="flex h-7 w-7 items-center justify-center border border-hazard-hair bg-hazard-glass">
              <Shield className="h-4 w-4 text-hazard" strokeWidth={2.25} />
            </div>
            <div className="min-w-0">
              <p className="truncate font-mono text-[0.7rem] font-bold uppercase tracking-[0.08em] text-phosphor">
                Sentinel Wallet
              </p>
              <p className="font-mono text-[0.55rem] uppercase tracking-[0.1em] text-ghost">
                User Operations
              </p>
            </div>
          </div>

          <nav className="flex flex-1 flex-col gap-px overflow-y-auto py-2">
            {navItems.map((item, i) => {
              const isActive = pathname === item.href || pathname.startsWith(item.href + "/");
              return (
                <Link key={item.href} href={item.href} className="block">
                  <div
                    className={cn(
                      "group flex items-center gap-2.5 border-l-2 px-3 py-2 font-mono text-[0.68rem] uppercase tracking-[0.06em] transition-colors",
                      isActive
                        ? "border-hazard bg-elev text-phosphor"
                        : "border-transparent text-dim hover:border-frame hover:bg-elev/50 hover:text-phosphor",
                    )}
                  >
                    <span className={cn("text-[0.55rem] tabular-nums", isActive ? "text-hazard" : "text-ghost")}>
                      {String(i).padStart(2, "0")}
                    </span>
                    <item.icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    <span className="truncate">{item.label}</span>
                  </div>
                </Link>
              );
            })}
          </nav>

          <div className="border-t border-frame px-3 py-2.5 font-mono text-[0.55rem] uppercase leading-relaxed tracking-[0.08em] text-ghost">
            <p>Session // Demo wallet</p>
            <p className="text-dim">Authenticated session</p>
            <button
              type="button"
              onClick={onLogout}
              className="mt-2 w-full border border-frame px-2 py-1 text-[0.6rem] uppercase tracking-[0.06em] text-dim transition-colors hover:border-hazard-hair hover:text-hazard"
            >
              Log out
            </button>
          </div>
        </aside>

        <main className="flex-1 overflow-y-auto bg-canvas p-3 md:p-4">
          {children}
        </main>
      </div>

      <GlobalAssistantWidget />
    </div>
  );
}