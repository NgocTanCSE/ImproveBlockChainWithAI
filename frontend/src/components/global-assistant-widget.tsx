"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { MessageCircle, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth-context";
import { fetchDashboardStats, fetchWalletStats } from "@/lib/api";
import DashboardAssistantPanel from "@/components/dashboard-assistant-panel";

type AssistantScope = "dashboard" | "wallet" | "case" | "policy" | "tracking";
type DashboardRoleKey = "system_admin" | "ai_data_engineer" | "security_analyst" | "compliance_risk_manager";

function isDashboardRoleKey(value: string | null): value is DashboardRoleKey {
  return value === "system_admin" || value === "ai_data_engineer" || value === "security_analyst" || value === "compliance_risk_manager";
}

function resolveScope(pathname: string): AssistantScope {
  if (pathname.startsWith("/reporting/tracking")) return "tracking";
  if (pathname.startsWith("/reporting/history")) return "case";
  if (pathname.startsWith("/reporting/dashboard")) return "dashboard";
  if (pathname.startsWith("/user/exchange") || pathname.startsWith("/user/history")) return "wallet";
  return "dashboard";
}

function resolveRoleKey(role?: string | null): "system_admin" | "ai_data_engineer" | "security_analyst" | "compliance_risk_manager" {
  if (role === "admin") return "system_admin";
  if (role === "analyst") return "security_analyst";
  return "compliance_risk_manager";
}

export default function GlobalAssistantWidget() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const scope = useMemo(() => resolveScope(pathname), [pathname]);
  const [currentScope, setCurrentScope] = useState<AssistantScope>(scope);
  const dashboardRoleKey = useMemo(() => {
    const roleParam = searchParams.get("role");
    if (isDashboardRoleKey(roleParam)) {
      return roleParam;
    }
    return resolveRoleKey(user?.role);
  }, [searchParams, user?.role]);
  const dashboardFeatureIndex = useMemo(() => {
    const rawFeature = searchParams.get("feature");
    const parsedFeature = Number(rawFeature);
    return Number.isInteger(parsedFeature) && parsedFeature >= 0 ? parsedFeature : 0;
  }, [searchParams]);
  const roleLabel = user?.username ?? "Operator";

  useEffect(() => {
    setCurrentScope(scope);
  }, [scope]);

  const { data: dashboardStats } = useQuery({
    queryKey: ["assistant-dashboard-stats"],
    queryFn: () => fetchDashboardStats(),
    enabled: open,
    staleTime: 30_000,
  });

  const { data: walletStats } = useQuery({
    queryKey: ["assistant-wallet-stats", user?.wallet_address],
    queryFn: () => fetchWalletStats(user!.wallet_address!),
    enabled: open && !!user?.wallet_address,
    staleTime: 30_000,
  });

  const assistantContext = useMemo(
    () => ({
      overview: dashboardStats?.overview,
      top_risky_wallets: [],
      wallet_focus: user?.wallet_address
        ? {
          address: user.wallet_address,
          exists: true,
          risk_score: walletStats?.wallet_info?.risk_score ?? 0,
          account_status: walletStats?.wallet_info?.account_status ?? walletStats?.account_status ?? null,
          label: user.username,
          transaction_count: walletStats?.total_transactions ?? 0,
          alert_count: 0,
        }
        : null,
      screen_scope: scope,
      dashboard_role: dashboardRoleKey,
      dashboard_feature_index: dashboardFeatureIndex,
    }),
    [dashboardStats?.overview, walletStats, dashboardFeatureIndex, dashboardRoleKey, scope, user?.username, user?.wallet_address]
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-5 right-5 z-[60] inline-flex h-14 w-14 items-center justify-center rounded-none border border-border-weak bg-bg-elevated text-text-primary  transition  "
        aria-label="Open assistant"
      >
        <MessageCircle className="h-6 w-6" />
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto border-border-weak bg-bg-panel text-text-primary ">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] uppercase tracking-[0.28em] text-text-muted">Assistant</p>
              <h2 className="mt-1 text-xl font-semibold text-text-primary">Global Operator Assistant</h2>
              <p className="mt-1 text-sm text-text-muted">Available across the whole app · {roleLabel} · {pathname}</p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setOpen(false)}
              className="text-text-muted hover:bg-bg-elevated hover:text-text-primary"
            >
              <X className="h-5 w-5" />
            </Button>
          </div>

          <DashboardAssistantPanel
            roleKey={dashboardRoleKey}
            roleLabel={roleLabel}
            currentScope={currentScope}
            walletAddress={user?.wallet_address}
            context={assistantContext}
            onScopeChange={(nextScope) => setCurrentScope(nextScope)}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
