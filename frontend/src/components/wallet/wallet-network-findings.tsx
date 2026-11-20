"use client";

import { GitBranch, Loader2, Repeat, Route, Share2, Waypoints } from "lucide-react";

import type { WalletNetwork } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Empty } from "@/components/ui/empty";
import { formatEth } from "./wallet-analytics";
import { shortAddress } from "./wallet-graph-layout";

type WalletNetworkFindingsProps = {
  network: WalletNetwork | null;
  loading?: boolean;
  highlight: Set<string> | null;
  onHighlight: (nodes: Set<string> | null) => void;
  onOpen: (address: string) => void;
};

function Stat({ label, value, hazard }: { label: string; value: string; hazard?: boolean }) {
  return (
    <div className="wallet-card px-3.5 py-3">
      <p className="wallet-label">{label}</p>
      <p className={`mt-1.5 font-mono text-[16px] font-semibold ${hazard ? "text-hazard" : "text-phosphor"}`}>
        {value}
      </p>
    </div>
  );
}

function FindingButton({ onClick, active }: { onClick: () => void; active: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-active={active}
      className="wallet-segment h-7 shrink-0 px-2.5 text-[11.5px]"
    >
      {active ? "Clear" : "Highlight"}
    </button>
  );
}

function FindingSection({
  title,
  count,
  icon,
  tone = "default",
  children,
}: {
  title: string;
  count: number;
  icon: React.ReactNode;
  tone?: "default" | "hazard";
  children: React.ReactNode;
}) {
  return (
    <section className="wallet-card">
      <header className="flex items-center gap-2 border-b border-frame px-4 py-2.5">
        <span className={tone === "hazard" ? "text-hazard" : "text-dim"}>{icon}</span>
        <span className="wallet-section-title">{title}</span>
        <Badge variant={tone === "hazard" ? "high" : "outline"} className="ml-auto">
          {count}
        </Badge>
      </header>
      <div className="divide-y divide-hair">{children}</div>
    </section>
  );
}

export function WalletNetworkFindings({
  network,
  loading = false,
  highlight,
  onHighlight,
  onOpen,
}: WalletNetworkFindingsProps) {
  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-10">
        <Loader2 className="h-4 w-4 animate-spin text-dim" />
        <span className="text-[13px] text-dim">Scanning network topology…</span>
      </div>
    );
  }

  if (!network) {
    return <Empty message="Network findings unavailable." />;
  }

  const { analysis, stats } = network;
  const findings =
    analysis.clusters.length +
    analysis.cycles.length +
    analysis.hubs.length +
    analysis.bridges.length +
    analysis.pass_through.length;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <Stat label="Wallets" value={String(stats.nodes)} />
        <Stat label="Links" value={String(stats.edges)} />
        <Stat label="Edge value" value={`${formatEth(stats.total_edge_value_eth, 2)} ETH`} />
        <Stat label="Risky wallets" value={String(stats.risky_nodes)} hazard={stats.risky_nodes > 0} />
        <Stat label="Blacklisted" value={String(stats.blacklisted_nodes)} hazard={stats.blacklisted_nodes > 0} />
        <Stat label="Max hop" value={String(stats.max_hop)} />
      </div>

      {network.truncated && (
        <div className="border-l-2 border-hazard bg-hazard-glass px-3 py-2 text-[12.5px] text-hazard">
          Node cap reached — {network.hidden_nodes} wallets hidden. Lower the depth or raise the minimum value.
        </div>
      )}

      {findings === 0 ? (
        <Empty message="No clusters, cycles, hubs, bridges or pass-through nodes above threshold." />
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {analysis.clusters.length > 0 && (
            <FindingSection title="Clusters" count={analysis.clusters.length} icon={<Share2 className="h-4 w-4" />}>
              {analysis.clusters.slice(0, 4).map((cluster) => {
                const members = new Set(cluster.members);
                const active = Boolean(highlight && Array.from(members).every((item) => highlight.has(item)));
                return (
                  <div key={cluster.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <div className="min-w-0">
                      <p className="text-[12.5px] text-phosphor">
                        Cluster #{cluster.id} · {cluster.size} wallets
                      </p>
                      <p className="text-[11.5px] text-ghost">
                        Max risk {cluster.max_risk.toFixed(1)}
                        {cluster.blacklisted_count > 0 ? ` · ${cluster.blacklisted_count} blacklisted` : ""}
                      </p>
                    </div>
                    <FindingButton active={active} onClick={() => onHighlight(active ? null : members)} />
                  </div>
                );
              })}
            </FindingSection>
          )}

          {analysis.cycles.length > 0 && (
            <FindingSection
              title="Return cycles"
              count={analysis.cycles.length}
              tone="hazard"
              icon={<Repeat className="h-4 w-4" />}
            >
              {analysis.cycles.slice(0, 4).map((cycle, index) => {
                const members = new Set(cycle.path);
                const active = Boolean(highlight && Array.from(members).every((item) => highlight.has(item)));
                return (
                  <div key={`cycle-${index}`} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate font-mono text-[12px] text-dim">
                        {cycle.path.map((item) => shortAddress(item, 5, 3)).join(" → ")}
                      </p>
                      <p className="text-[11.5px] text-ghost">
                        {cycle.hop_count} hops · {formatEth(cycle.total_value_eth)} ETH
                      </p>
                    </div>
                    <FindingButton active={active} onClick={() => onHighlight(active ? null : members)} />
                  </div>
                );
              })}
            </FindingSection>
          )}

          {analysis.hubs.length > 0 && (
            <FindingSection title="Hubs" count={analysis.hubs.length} icon={<Waypoints className="h-4 w-4" />}>
              {analysis.hubs.slice(0, 4).map((hub) => {
                const active = Boolean(highlight?.has(hub.address));
                return (
                  <div key={hub.address} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => onOpen(hub.address)}
                      className="min-w-0 text-left"
                    >
                      <span className="block truncate font-mono text-[12px] text-phosphor hover:text-hazard">
                        {shortAddress(hub.address)}
                      </span>
                      <span className="block text-[11.5px] text-ghost">
                        In {hub.inbound_from} / out {hub.outbound_to} · {formatEth(hub.total_value_eth)} ETH
                      </span>
                    </button>
                    <FindingButton
                      active={active}
                      onClick={() => onHighlight(active ? null : new Set([hub.address]))}
                    />
                  </div>
                );
              })}
            </FindingSection>
          )}

          {analysis.bridges.length > 0 && (
            <FindingSection title="Bridges" count={analysis.bridges.length} icon={<GitBranch className="h-4 w-4" />}>
              {analysis.bridges.slice(0, 4).map((bridge) => {
                const active = Boolean(highlight?.has(bridge.address));
                return (
                  <div key={bridge.address} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => onOpen(bridge.address)}
                      className="min-w-0 text-left"
                    >
                      <span className="block truncate font-mono text-[12px] text-phosphor hover:text-hazard">
                        {shortAddress(bridge.address)}
                      </span>
                      <span className="block text-[11.5px] text-ghost">
                        Removal disconnects {bridge.disconnects} wallets
                      </span>
                    </button>
                    <FindingButton
                      active={active}
                      onClick={() => onHighlight(active ? null : new Set([bridge.address]))}
                    />
                  </div>
                );
              })}
            </FindingSection>
          )}

          {analysis.pass_through.length > 0 && (
            <FindingSection
              title="Pass-through"
              count={analysis.pass_through.length}
              tone="hazard"
              icon={<Route className="h-4 w-4" />}
            >
              {analysis.pass_through.slice(0, 4).map((item) => {
                const active = Boolean(highlight?.has(item.address));
                return (
                  <div key={item.address} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => onOpen(item.address)}
                      className="min-w-0 text-left"
                    >
                      <span className="block truncate font-mono text-[12px] text-phosphor hover:text-hazard">
                        {shortAddress(item.address)}
                      </span>
                      <span className="block text-[11.5px] text-ghost">
                        In {formatEth(item.in_eth)} / out {formatEth(item.out_eth)} · ratio{" "}
                        {(item.ratio * 100).toFixed(0)}%
                      </span>
                    </button>
                    <FindingButton
                      active={active}
                      onClick={() => onHighlight(active ? null : new Set([item.address]))}
                    />
                  </div>
                );
              })}
            </FindingSection>
          )}
        </div>
      )}
    </div>
  );
}

export default WalletNetworkFindings;