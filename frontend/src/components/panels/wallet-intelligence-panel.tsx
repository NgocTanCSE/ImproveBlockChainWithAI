"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { Alert } from "@/lib/api";
import { useToast } from "@/lib/toast-context";
import { formatAddress, formatDateTime } from "../dashboard-utils";

import { Zone, ZoneBody } from "@/components/ui/zone";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Search, Network, ArrowUpRight } from "lucide-react";

const ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

const SEVERITY_WEIGHT: Record<string, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
  INFO: 0,
};

type WalletRollup = {
  address: string;
  risk: number;
  alerts: number;
  severity: string;
  lastSeen: string | null;
};

export default function WalletIntelligencePanel({
  alerts,
  contextQuery,
}: {
  alerts: Alert[];
  contextQuery: string;
}) {
  const router = useRouter();
  const { notify } = useToast();
  const [query, setQuery] = useState("");

  const wallets = useMemo<WalletRollup[]>(() => {
    const map = new Map<string, WalletRollup>();

    alerts.forEach((alert) => {
      const address = (alert.wallet_address || "").toLowerCase();
      if (!address) return;

      const severity = String(alert.severity || "LOW").toUpperCase();
      const existing = map.get(address);

      if (!existing) {
        map.set(address, {
          address,
          risk: alert.risk_score ?? 0,
          alerts: 1,
          severity,
          lastSeen: alert.detected_at ?? null,
        });
        return;
      }

      existing.alerts += 1;
      existing.risk = Math.max(existing.risk, alert.risk_score ?? 0);
      if ((SEVERITY_WEIGHT[severity] ?? 0) > (SEVERITY_WEIGHT[existing.severity] ?? 0)) {
        existing.severity = severity;
      }
      if (alert.detected_at && (!existing.lastSeen || new Date(alert.detected_at) > new Date(existing.lastSeen))) {
        existing.lastSeen = alert.detected_at;
      }
    });

    return Array.from(map.values())
      .sort((left, right) => right.risk - left.risk || right.alerts - left.alerts)
      .slice(0, 12);
  }, [alerts]);

  function openWallet(address: string) {
    const target = address.trim().toLowerCase();
    if (!ADDRESS_RE.test(target)) {
      notify("Enter a valid 0x wallet address (42 characters)", "error");
      return;
    }
    router.push(`/insights/wallet/${target}${contextQuery}`);
  }

  return (
    <Zone label="WALLET INTELLIGENCE">
      <ZoneBody className="flex flex-col gap-[var(--zone-gap)]">
        <div className="shrink-0">
          <div className="flex items-center gap-2">
            <Network className="h-4 w-4 text-dim" />
            <h3 className="text-sm font-semibold text-phosphor">Criminal-network detection &amp; AI scoring</h3>
          </div>
          <p className="mt-1 text-xs text-ghost">
            Map counterparties, trace multi-hop flows, and score any wallet with the AI model. Pick a flagged wallet
            below or enter an address to open the full drill-down.
          </p>
        </div>

        <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") openWallet(query);
              }}
              placeholder="Enter wallet address (0x...)"
              className="pl-7 font-mono"
            />
            <Search className="absolute left-2.5 top-2.5 h-3 w-3 text-dim" />
          </div>
          <Button type="button" onClick={() => openWallet(query)} className="justify-center">
            ANALYZE WALLET
          </Button>
        </div>

        <div className="shrink-0 font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">
          Flagged wallets from the current alert stream
        </div>

        <div className="shrink-0 border border-frame rounded-none">
          {wallets.length === 0 ? (
            <div className="p-8 text-center font-mono text-xs text-ghost">NO WALLETS IN THE CURRENT ALERT STREAM</div>
          ) : (
            <div className="divide-y divide-frame">
              {wallets.map((wallet) => (
                <button
                  key={wallet.address}
                  type="button"
                  onClick={() => openWallet(wallet.address)}
                  className="flex w-full items-center justify-between gap-3 bg-panel p-3 text-left text-xs transition-colors hover:bg-elev/40"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-mono font-bold text-phosphor">{formatAddress(wallet.address)}</span>
                      <Badge variant={wallet.severity === "CRITICAL" || wallet.severity === "HIGH" ? "critical" : "medium"}>
                        {wallet.severity}
                      </Badge>
                    </div>
                    <p className="mt-0.5 font-mono text-[10px] text-ghost">
                      {wallet.alerts} alert{wallet.alerts === 1 ? "" : "s"} · last seen{" "}
                      {wallet.lastSeen ? formatDateTime(wallet.lastSeen) : "—"}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono text-xs font-bold text-hazard">{Number(wallet.risk).toFixed(0)}%</span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-dim" />
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="shrink-0 font-mono text-[0.65rem] uppercase tracking-[0.06em] text-ghost">
          Drill-down includes: flow graph · counterparty mix · AI deep scan · neural verdict
        </div>
      </ZoneBody>
    </Zone>
  );
}