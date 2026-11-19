"use client";

import { useMemo, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Link2, Loader2, Search } from "lucide-react";

import type { WalletNetwork } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  type CounterpartyDirection,
  type CounterpartyRow,
  buildCounterpartyMix,
  formatEth,
  formatPercent,
} from "./wallet-analytics";
import { shortAddress } from "./wallet-graph-layout";

type WalletCounterpartyMixProps = {
  network: WalletNetwork | null;
  loading?: boolean;
  error?: string | null;
  onOpen: (address: string) => void;
  onInvalidAddress?: (address: string) => void;
  onReload: () => void;
};

type SortKey = "value" | "tx" | "risk" | "last";
type DirectionFilter = "all" | "in" | "out" | "both";

const PAGE_SIZE = 10;

function directionLabel(direction: CounterpartyDirection): string {
  if (direction === "both") return "BOTH";
  return direction === "in" ? "IN" : "OUT";
}

function riskVariant(score: number): "critical" | "high" | "medium" | "low" {
  if (score >= 90) return "critical";
  if (score >= 70) return "high";
  if (score >= 50) return "medium";
  return "low";
}

function Kpi({ label, value, unit, tone }: { label: string; value: string; unit?: string; tone?: "hazard" | "dim" }) {
  return (
    <div className="bg-panel p-2.5">
      <p className="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">{label}</p>
      <p
        className={`mt-1 font-mono text-[0.95rem] font-bold leading-none ${
          tone === "hazard" ? "text-hazard" : tone === "dim" ? "text-dim" : "text-phosphor"
        }`}
      >
        {value}
        {unit && <span className="ml-1 text-[0.55rem] font-normal uppercase tracking-wider text-ghost">{unit}</span>}
      </p>
    </div>
  );
}

function ShareRow({ row, side }: { row: CounterpartyRow; side: "in" | "out" }) {
  const value = side === "in" ? row.inEth : row.outEth;
  return (
    <div className="flex items-center justify-between gap-2 border-b border-hair py-1.5 last:border-b-0">
      <div className="flex min-w-0 items-center gap-1.5">
        {side === "in" ? (
          <ArrowDownLeft className="h-3 w-3 shrink-0 text-dim" />
        ) : (
          <ArrowUpRight className="h-3 w-3 shrink-0 text-hazard" />
        )}
        <span className="truncate font-mono text-[0.58rem] text-dim">
          {row.label || shortAddress(row.address)}
        </span>
      </div>
      <div className="shrink-0 text-right">
        <p className="font-mono text-[0.58rem] text-phosphor">{formatEth(value)} ETH</p>
        <p className="font-mono text-[0.5rem] uppercase tracking-[0.05em] text-ghost">
          {formatPercent(row.share)} of flow
        </p>
      </div>
    </div>
  );
}

export function WalletCounterpartyMix({
  network,
  loading = false,
  error = null,
  onOpen,
  onInvalidAddress,
  onReload,
}: WalletCounterpartyMixProps) {
  const [sortKey, setSortKey] = useState<SortKey>("value");
  const [direction, setDirection] = useState<DirectionFilter>("all");
  const [riskyOnly, setRiskyOnly] = useState(false);
  const [hideSinks, setHideSinks] = useState(false);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);

  const mix = useMemo(
    () => (network ? buildCounterpartyMix(network) : null),
    [network],
  );

  const rows = useMemo(() => {
    if (!mix) return [];
    const needle = query.trim().toLowerCase();
    const filtered = mix.rows.filter((row) => {
      if (hideSinks && row.isSink) return false;
      if (riskyOnly && !(row.riskScore >= 60 || row.isBlacklisted)) return false;
      if (direction !== "all" && row.direction !== direction) return false;
      if (!needle) return true;
      return (
        row.address.toLowerCase().includes(needle) ||
        (row.label || "").toLowerCase().includes(needle) ||
        row.entityType.toLowerCase().includes(needle)
      );
    });
    return filtered.sort((left, right) => {
      if (sortKey === "tx") return right.inTx + right.outTx - (left.inTx + left.outTx);
      if (sortKey === "risk") return right.riskScore - left.riskScore;
      if (sortKey === "last") {
        return (new Date(right.lastSeen || 0).getTime() || 0) - (new Date(left.lastSeen || 0).getTime() || 0);
      }
      return right.totalEth - left.totalEth;
    });
  }, [mix, query, hideSinks, riskyOnly, direction, sortKey]);

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-16">
        <Loader2 className="h-5 w-5 animate-spin text-dim" />
        <p className="font-mono text-[0.58rem] uppercase tracking-[0.08em] text-ghost">Aggregating counterparties...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center">
        <p className="font-mono text-[0.62rem] uppercase tracking-[0.06em] text-hazard">{error}</p>
        <Button variant="outline" size="sm" onClick={onReload}>
          Retry
        </Button>
      </div>
    );
  }

  if (!network || !mix || mix.rows.length === 0) {
    return <Empty message="No counterparties in the selected window." />;
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-px bg-frame lg:grid-cols-4">
        <Kpi label="Total out" value={formatEth(mix.totals.outEth)} unit="ETH" tone="hazard" />
        <Kpi label="Total in" value={formatEth(mix.totals.inEth)} unit="ETH" />
        <Kpi label="Net flow" value={formatEth(mix.totals.netEth)} unit="ETH" tone={mix.totals.netEth < 0 ? "hazard" : "dim"} />
        <Kpi label="Counterparties" value={String(mix.totals.counterparties)} tone="dim" />
      </div>

      <div className="grid grid-cols-1 gap-[var(--zone-gap)] lg:grid-cols-3">
        <div className="border border-frame bg-deck p-2.5">
          <p className="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">Concentration</p>
          <div className="mt-1.5 space-y-1 font-mono text-[0.6rem]">
            <div className="flex justify-between gap-2">
              <span className="text-dim">Top-1 share</span>
              <span className="text-phosphor">{formatPercent(mix.concentration.top1)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-dim">Top-5 share</span>
              <span className="text-phosphor">{formatPercent(mix.concentration.top5)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-dim">HHI</span>
              <span className={mix.concentration.hhi >= 0.25 ? "text-hazard" : "text-phosphor"}>
                {mix.concentration.hhi.toFixed(3)}
              </span>
            </div>
          </div>
        </div>

        <div className="border border-frame bg-deck p-2.5">
          <p className="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">Risk exposure</p>
          <div className="mt-1.5 space-y-1 font-mono text-[0.6rem]">
            <div className="flex justify-between gap-2">
              <span className="text-dim">Risky counterparties</span>
              <span className="text-phosphor">{mix.exposure.riskyCount}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-dim">Value to risk ≥ 60</span>
              <span className={mix.exposure.riskyValuePct > 0.3 ? "text-hazard" : "text-phosphor"}>
                {formatPercent(mix.exposure.riskyValuePct)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-dim">Blacklist / invalid / sink</span>
              <span className="text-phosphor">
                {mix.exposure.blacklistCount} / {mix.exposure.invalidCount} / {mix.exposure.sinkCount}
              </span>
            </div>
          </div>
        </div>

        <div className="border border-frame bg-deck p-2.5">
          <p className="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">Composition by entity</p>
          <div className="mt-1.5 space-y-1 font-mono text-[0.6rem]">
            {mix.composition.slice(0, 6).map((item) => (
              <div key={item.entityType} className="flex justify-between gap-2">
                <span className="truncate text-dim">{item.entityType}</span>
                <span className="shrink-0 text-phosphor">
                  {item.count} · {formatEth(item.valueEth, 2)}
                </span>
              </div>
            ))}
            {mix.composition.length === 0 && <span className="text-ghost">No entity metadata</span>}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-[var(--zone-gap)] lg:grid-cols-2">
        <div className="border border-frame bg-deck p-2.5">
          <p className="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">Top inflow</p>
          <div className="mt-1">
            {mix.topInflow.length ? (
              mix.topInflow.map((row) => <ShareRow key={`in-${row.address}`} row={row} side="in" />)
            ) : (
              <p className="py-2 font-mono text-[0.58rem] text-ghost">No inbound flow</p>
            )}
          </div>
        </div>
        <div className="border border-frame bg-deck p-2.5">
          <p className="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">Top outflow</p>
          <div className="mt-1">
            {mix.topOutflow.length ? (
              mix.topOutflow.map((row) => <ShareRow key={`out-${row.address}`} row={row} side="out" />)
            ) : (
              <p className="py-2 font-mono text-[0.58rem] text-ghost">No outbound flow</p>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2 h-3 w-3 text-ghost" />
          <input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
            placeholder="Search address / label"
            aria-label="Search counterparties"
            className="w-52 border border-frame bg-panel py-1 pl-7 pr-2 font-mono text-[0.6rem] text-phosphor outline-none placeholder:text-ghost focus:border-hazard-hair"
          />
        </div>
        <div className="flex gap-px">
          {(["all", "in", "out", "both"] as DirectionFilter[]).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                setDirection(value);
                setPage(1);
              }}
              className={`border px-2 py-0.5 font-mono text-[0.55rem] uppercase tracking-[0.06em] ${
                direction === value
                  ? "border-hazard-hair bg-hazard-glass text-hazard"
                  : "border-frame bg-panel text-dim hover:text-phosphor"
              }`}
            >
              {value}
            </button>
          ))}
        </div>
        <label className="inline-flex cursor-pointer items-center gap-1.5 font-mono text-[0.55rem] uppercase tracking-[0.06em] text-dim">
          <input
            type="checkbox"
            checked={riskyOnly}
            onChange={(event) => {
              setRiskyOnly(event.target.checked);
              setPage(1);
            }}
            className="h-3 w-3 accent-[var(--hazard)]"
          />
          Risky only
        </label>
        <label className="inline-flex cursor-pointer items-center gap-1.5 font-mono text-[0.55rem] uppercase tracking-[0.06em] text-dim">
          <input
            type="checkbox"
            checked={hideSinks}
            onChange={(event) => {
              setHideSinks(event.target.checked);
              setPage(1);
            }}
            className="h-3 w-3 accent-[var(--hazard)]"
          />
          Hide sinks
        </label>
        <select
          value={sortKey}
          onChange={(event) => setSortKey(event.target.value as SortKey)}
          aria-label="Sort counterparties"
          className="ml-auto border border-frame bg-panel px-2 py-1 font-mono text-[0.55rem] uppercase tracking-[0.06em] text-dim outline-none"
        >
          <option value="value">Sort: value</option>
          <option value="tx">Sort: tx count</option>
          <option value="risk">Sort: risk</option>
          <option value="last">Sort: last seen</option>
        </select>
      </div>

      {rows.length === 0 ? (
        <Empty message="No counterparties match the current filter." />
      ) : (
        <div className="border border-frame">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Counterparty</TableHead>
                <TableHead>Direction</TableHead>
                <TableHead>Entity</TableHead>
                <TableHead className="text-right">Risk</TableHead>
                <TableHead className="text-right">TX</TableHead>
                <TableHead className="text-right">Value</TableHead>
                <TableHead className="text-right">Last seen</TableHead>
                <TableHead className="text-right">Open</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pageRows.map((row) => (
                <TableRow key={row.address}>
                  <TableCell>
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Link2 className="h-3 w-3 shrink-0 text-ghost" />
                      <div className="min-w-0">
                        <p className="truncate font-mono text-[0.6rem] text-phosphor">
                          {row.label || shortAddress(row.address)}
                        </p>
                        <p className="truncate font-mono text-[0.52rem] text-ghost">{row.address}</p>
                      </div>
                      {row.isSink && <Badge variant="outline">Sink</Badge>}
                      {row.invalidAddress && <Badge variant="medium">Invalid</Badge>}
                    </div>
                  </TableCell>
                  <TableCell>
                    <span className="font-mono text-[0.55rem] uppercase tracking-[0.05em] text-dim">
                      {directionLabel(row.direction)}
                    </span>
                  </TableCell>
                  <TableCell className="font-mono text-[0.58rem] text-dim">{row.entityType}</TableCell>
                  <TableCell className="text-right">
                    <Badge variant={riskVariant(row.riskScore)}>{Number(row.riskScore || 0).toFixed(0)}</Badge>
                  </TableCell>
                  <TableCell className="text-right font-mono text-[0.58rem] text-dim">
                    {row.inTx}/{row.outTx}
                  </TableCell>
                  <TableCell className="text-right font-mono text-[0.6rem] font-bold text-phosphor">
                    {formatEth(row.totalEth)}
                  </TableCell>
                  <TableCell className="text-right font-mono text-[0.55rem] text-ghost">
                    {row.lastSeen ? new Date(row.lastSeen).toLocaleDateString() : "—"}
                  </TableCell>
                  <TableCell className="text-right">
                    {row.invalidAddress ? (
                      <button
                        type="button"
                        onClick={() => onInvalidAddress?.(row.address)}
                        className="font-mono text-[0.55rem] uppercase tracking-[0.05em] text-ghost hover:text-hazard"
                      >
                        Inspect
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOpen(row.address)}
                        className="font-mono text-[0.55rem] uppercase tracking-[0.05em] text-dim hover:text-hazard"
                      >
                        Open
                      </button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-frame bg-deck px-2.5 py-2 font-mono text-[0.55rem] uppercase tracking-[0.06em] text-ghost">
            <span>
              Showing {(safePage - 1) * PAGE_SIZE + 1}-{Math.min(rows.length, safePage * PAGE_SIZE)} of {rows.length}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                disabled={safePage <= 1}
                className="border border-frame bg-panel px-2 py-0.5 text-dim hover:text-phosphor disabled:opacity-30"
              >
                Prev
              </button>
              <span className="px-1 text-dim">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                disabled={safePage >= totalPages}
                className="border border-frame bg-panel px-2 py-0.5 text-dim hover:text-phosphor disabled:opacity-30"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default WalletCounterpartyMix;