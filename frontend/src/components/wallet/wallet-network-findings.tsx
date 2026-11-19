"use client";

import { GitBranch, Loader2, Network, Repeat, Route, Share2, Waypoints } from "lucide-react";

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
    <div className="bg-panel px-2.5 py-1.5">
      <p className="font-mono text-[0.5rem] uppercase tracking-[0.08em] text-ghost">{label}</p>
      <p className={`mt-0.5 font-mono text-[0.75rem] font-bold ${hazard ? "text-hazard" : "text-phosphor"}`}>{value}</p>
    </div>
  );
}

function FindingButton({ onClick, active }: { onClick: () => void; active: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`shrink-0 border px-1.5 py-0.5 font-mono text-[0.5rem] uppercase tracking-[0.05em] transition-colors ${
        active
          ? "border-hazard-hair bg-hazard-glass text-hazard"
          : "border-frame bg-panel text-ghost hover:text-phosphor"
      }`}
    >
      {active ? "Clear" : "Highlight"}
    </button>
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
      <div className="flex items-center justify-center gap-2 py-8">
        <Loader2 className="h-4 w-4 animate-spin text-dim" />
        <span className="font-mono text-[0.58rem] uppercase tracking-[0.06em] text-ghost">Scanning network topology...</span>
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
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-px bg-frame lg:grid-cols-6">
        <Stat label="Nodes" value={String(stats.nodes)} />
        <Stat label="Edges" value={String(stats.edges)} />
        <Stat label="Edge value" value={`${formatEth(stats.total_edge_value_eth, 2)} ETH`} />
        <Stat label="Risky nodes" value={String(stats.risky_nodes)} hazard={stats.risky_nodes > 0} />
        <Stat label="Blacklisted" value={String(stats.blacklisted_nodes)} hazard={stats.blacklisted_nodes > 0} />
        <Stat label="Max hop" value={String(stats.max_hop)} />
      </div>

      {network.truncated && (
        <div className="border-l-2 border-hazard bg-hazard-glass px-2.5 py-1.5 font-mono text-[0.55rem] uppercase tracking-[0.06em] text-hazard">
          Node cap reached — {network.hidden_nodes} node(s) hidden. Lower depth or raise the minimum value.
        </div>
      )}

      {findings === 0 ? (
        <Empty message="No clusters, cycles, hubs, bridges or pass-through nodes above threshold." />
      ) : (
        <div className="grid grid-cols-1 gap-[var(--zone-gap)] lg:grid-cols-2">
          {analysis.clusters.length > 0 && (
            <section className="border border-frame bg-deck">
              <header className="flex items-center gap-1.5 border-b border-frame px-2.5 py-1.5">
                <Share2 className="h-3 w-3 text-dim" />
                <span className="font-mono text-[0.55rem] uppercase tracking-[0.07em] text-dim">Clusters</span>
                <Badge variant="outline" className="ml-auto">{analysis.clusters.length}</Badge>
              </header>
              <div className="divide-y divide-hair">
                {analysis.clusters.slice(0, 4).map((cluster) => {
                  const members = new Set(cluster.members);
                  const active = Boolean(highlight && Array.from(members).every((item) => highlight.has(item)));
                  return (
                    <div key={cluster.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                      <div className="min-w-0">
                        <p className="font-mono text-[0.58rem] text-phosphor">
                          Cluster #{cluster.id} · {cluster.size} wallets
                        </p>
                        <p className="font-mono text-[0.52rem] text-ghost">
                          Max risk {cluster.max_risk.toFixed(1)}
                          {cluster.blacklisted_count > 0 ? ` · ${cluster.blacklisted_count} blacklisted` : ""}
                        </p>
                      </div>
                      <FindingButton
                        active={active}
                        onClick={() => onHighlight(active ? null : members)}
                      />
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {analysis.cycles.length > 0 && (
            <section className="border border-frame bg-deck">
              <header className="flex items-center gap-1.5 border-b border-frame px-2.5 py-1.5">
                <Repeat className="h-3 w-3 text-hazard" />
                <span className="font-mono text-[0.55rem] uppercase tracking-[0.07em] text-dim">Return cycles</span>
                <Badge variant="high" className="ml-auto">{analysis.cycles.length}</Badge>
              </header>
              <div className="divide-y divide-hair">
                {analysis.cycles.slice(0, 4).map((cycle, index) => {
                  const members = new Set(cycle.path);
                  const active = Boolean(highlight && Array.from(members).every((item) => highlight.has(item)));
                  return (
                    <div key={`cycle-${index}`} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                      <div className="min-w-0">
                        <p className="truncate font-mono text-[0.55rem] text-dim">
                          {cycle.path.map((item) => shortAddress(item, 5, 3)).join(" → ")}
                        </p>
                        <p className="font-mono text-[0.52rem] text-ghost">
                          {cycle.hop_count} hops · {formatEth(cycle.total_value_eth)} ETH
                        </p>
                      </div>
                      <FindingButton active={active} onClick={() => onHighlight(active ? null : members)} />
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {analysis.hubs.length > 0 && (
            <section className="border border-frame bg-deck">
              <header className="flex items-center gap-1.5 border-b border-frame px-2.5 py-1.5">
                <Waypoints className="h-3 w-3 text-dim" />
                <span className="font-mono text-[0.55rem] uppercase tracking-[0.07em] text-dim">Hubs</span>
                <Badge variant="outline" className="ml-auto">{analysis.hubs.length}</Badge>
              </header>
              <div className="divide-y divide-hair">
                {analysis.hubs.slice(0, 4).map((hub) => {
                  const active = Boolean(highlight?.has(hub.address));
                  return (
                    <div key={hub.address} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                      <button
                        type="button"
                        onClick={() => onOpen(hub.address)}
                        className="min-w-0 text-left font-mono text-[0.55rem] text-dim hover:text-hazard"
                      >
                        <span className="block truncate">{shortAddress(hub.address)}</span>
                        <span className="block text-[0.5rem] uppercase tracking-[0.05em] text-ghost">
                          in {hub.inbound_from} / out {hub.outbound_to} · {formatEth(hub.total_value_eth)} ETH
                        </span>
                      </button>
                      <FindingButton
                        active={active}
                        onClick={() => onHighlight(active ? null : new Set([hub.address]))}
                      />
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {analysis.bridges.length > 0 && (
            <section className="border border-frame bg-deck">
              <header className="flex items-center gap-1.5 border-b border-frame px-2.5 py-1.5">
                <GitBranch className="h-3 w-3 text-dim" />
                <span className="font-mono text-[0.55rem] uppercase tracking-[0.07em] text-dim">Bridges</span>
                <Badge variant="outline" className="ml-auto">{analysis.bridges.length}</Badge>
              </header>
              <div className="divide-y divide-hair">
                {analysis.bridges.slice(0, 4).map((bridge) => {
                  const active = Boolean(highlight?.has(bridge.address));
                  return (
                    <div key={bridge.address} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                      <button
                        type="button"
                        onClick={() => onOpen(bridge.address)}
                        className="min-w-0 text-left font-mono text-[0.55rem] text-dim hover:text-hazard"
                      >
                        <span className="block truncate">{shortAddress(bridge.address)}</span>
                        <span className="block text-[0.5rem] uppercase tracking-[0.05em] text-ghost">
                          removal disconnects {bridge.disconnects} nodes
                        </span>
                      </button>
                      <FindingButton
                        active={active}
                        onClick={() => onHighlight(active ? null : new Set([bridge.address]))}
                      />
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {analysis.pass_through.length > 0 && (
            <section className="border border-frame bg-deck">
              <header className="flex items-center gap-1.5 border-b border-frame px-2.5 py-1.5">
                <Route className="h-3 w-3 text-hazard" />
                <span className="font-mono text-[0.55rem] uppercase tracking-[0.07em] text-dim">Pass-through</span>
                <Badge variant="medium" className="ml-auto">{analysis.pass_through.length}</Badge>
              </header>
              <div className="divide-y divide-hair">
                {analysis.pass_through.slice(0, 4).map((item) => {
                  const active = Boolean(highlight?.has(item.address));
                  return (
                    <div key={item.address} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                      <button
                        type="button"
                        onClick={() => onOpen(item.address)}
                        className="min-w-0 text-left font-mono text-[0.55rem] text-dim hover:text-hazard"
                      >
                        <span className="block truncate">{shortAddress(item.address)}</span>
                        <span className="block text-[0.5rem] uppercase tracking-[0.05em] text-ghost">
                          in {formatEth(item.in_eth)} / out {formatEth(item.out_eth)} · ratio {(item.ratio * 100).toFixed(0)}%
                        </span>
                      </button>
                      <FindingButton
                        active={active}
                        onClick={() => onHighlight(active ? null : new Set([item.address]))}
                      />
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}

      <p className="flex items-center gap-1.5 font-mono text-[0.52rem] uppercase tracking-[0.06em] text-ghost">
        <Network className="h-3 w-3" />
        Findings are derived from the {network.depth}-hop, {network.direction}-direction graph · clusters via union-find,
        cycles ≤ 3 hops, hubs ≥ 3 distinct neighbours, bridges via root reachability.
      </p>
    </div>
  );
}

export default WalletNetworkFindings;