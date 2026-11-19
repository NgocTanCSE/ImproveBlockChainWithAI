import type { WalletNetwork, WalletRiskBreakdown, WalletScanResult } from "@/lib/api";

/*
 * Pure aggregation for the counterparty mix + the neural verdict.
 * Everything is derived from the API payload — no invented scores.
 */

export type CounterpartyDirection = "in" | "out" | "both";

export type CounterpartyRow = {
  address: string;
  label: string | null;
  entityType: string;
  riskScore: number;
  accountStatus: string | null;
  isBlacklisted: boolean;
  isSink: boolean;
  invalidAddress: boolean;
  inTx: number;
  outTx: number;
  inEth: number;
  outEth: number;
  totalEth: number;
  netEth: number;
  share: number;
  direction: CounterpartyDirection;
  lastSeen: string | null;
};

export type CounterpartyMix = {
  rows: CounterpartyRow[];
  totals: { inEth: number; outEth: number; netEth: number; counterparties: number };
  concentration: { top1: number; top5: number; hhi: number };
  exposure: {
    riskyCount: number;
    riskyValueEth: number;
    riskyValuePct: number;
    blacklistCount: number;
    invalidCount: number;
    sinkCount: number;
  };
  composition: Array<{ entityType: string; count: number; valueEth: number }>;
  topInflow: CounterpartyRow[];
  topOutflow: CounterpartyRow[];
};

type Accumulator = {
  inTx: number;
  outTx: number;
  inEth: number;
  outEth: number;
  lastSeen: string | null;
};

function laterTimestamp(left: string | null, right: string | null): string | null {
  if (!left) return right;
  if (!right) return left;
  return new Date(right).getTime() > new Date(left).getTime() ? right : left;
}

export function buildCounterpartyMix(network: WalletNetwork): CounterpartyMix {
  const root = network.root;
  const nodeMap = new Map(network.nodes.map((node) => [node.id, node]));
  const accumulators = new Map<string, Accumulator>();

  const touch = (address: string): Accumulator => {
    const current = accumulators.get(address);
    if (current) return current;
    const next: Accumulator = { inTx: 0, outTx: 0, inEth: 0, outEth: 0, lastSeen: null };
    accumulators.set(address, next);
    return next;
  };

  for (const edge of network.edges) {
    const value = Number(edge.total_value_eth || 0);
    const count = Number(edge.tx_count || 0);
    if (edge.target === root) {
      const item = touch(edge.source);
      item.inTx += count;
      item.inEth += value;
      item.lastSeen = laterTimestamp(item.lastSeen, edge.last_seen);
    }
    if (edge.source === root) {
      const item = touch(edge.target);
      item.outTx += count;
      item.outEth += value;
      item.lastSeen = laterTimestamp(item.lastSeen, edge.last_seen);
    }
  }

  const rawRows = Array.from(accumulators.entries()).map(([address, item]) => {
    const node = nodeMap.get(address);
    const totalEth = item.inEth + item.outEth;
    const direction: CounterpartyDirection =
      item.inEth > 0 && item.outEth > 0 ? "both" : item.inEth > 0 ? "in" : "out";
    return {
      address,
      label: node?.label ?? null,
      entityType: node?.entity_type || "Unknown",
      riskScore: Number(node?.risk_score || 0),
      accountStatus: node?.account_status ?? null,
      isBlacklisted: Boolean(node?.is_blacklisted),
      isSink: Boolean(node?.is_sink),
      invalidAddress: Boolean(node?.invalid_address),
      inTx: item.inTx,
      outTx: item.outTx,
      inEth: item.inEth,
      outEth: item.outEth,
      totalEth,
      netEth: item.inEth - item.outEth,
      share: 0,
      direction,
      lastSeen: item.lastSeen,
    } satisfies CounterpartyRow;
  });

  const inEth = rawRows.reduce((sum, row) => sum + row.inEth, 0);
  const outEth = rawRows.reduce((sum, row) => sum + row.outEth, 0);
  const totalEth = inEth + outEth;

  const rows = rawRows
    .map((row) => ({ ...row, share: totalEth > 0 ? row.totalEth / totalEth : 0 }))
    .sort(
      (left, right) =>
        right.totalEth - left.totalEth ||
        right.riskScore - left.riskScore ||
        left.address.localeCompare(right.address),
    );

  const shares = rows.map((row) => row.share).sort((left, right) => right - left);
  const hhi = shares.reduce((sum, share) => sum + share * share, 0);
  const riskyRows = rows.filter((row) => row.riskScore >= 60);
  const riskyValueEth = riskyRows.reduce((sum, row) => sum + row.totalEth, 0);

  const compositionMap = new Map<string, { count: number; valueEth: number }>();
  for (const row of rows) {
    const bucket = compositionMap.get(row.entityType) ?? { count: 0, valueEth: 0 };
    bucket.count += 1;
    bucket.valueEth += row.totalEth;
    compositionMap.set(row.entityType, bucket);
  }
  const composition = Array.from(compositionMap.entries())
    .map(([entityType, bucket]) => ({ entityType, ...bucket }))
    .sort((left, right) => right.valueEth - left.valueEth || right.count - left.count);

  return {
    rows,
    totals: {
      inEth,
      outEth,
      netEth: inEth - outEth,
      counterparties: rows.length,
    },
    concentration: {
      top1: shares[0] ?? 0,
      top5: shares.slice(0, 5).reduce((sum, share) => sum + share, 0),
      hhi,
    },
    exposure: {
      riskyCount: riskyRows.length,
      riskyValueEth,
      riskyValuePct: totalEth > 0 ? riskyValueEth / totalEth : 0,
      blacklistCount: rows.filter((row) => row.isBlacklisted).length,
      invalidCount: rows.filter((row) => row.invalidAddress).length,
      sinkCount: rows.filter((row) => row.isSink).length,
    },
    composition,
    topInflow: rows
      .filter((row) => row.inEth > 0)
      .sort((left, right) => right.inEth - left.inEth)
      .slice(0, 5),
    topOutflow: rows
      .filter((row) => row.outEth > 0)
      .sort((left, right) => right.outEth - left.outEth)
      .slice(0, 5),
  };
}

/* ------------------------------------------------------------------ *
 * Neural verdict
 * ------------------------------------------------------------------ */

export type VerdictFactorSource = "BLACKLIST" | "HEURISTIC" | "ML" | "NETWORK" | "STORED";

export type VerdictFactor = {
  id: string;
  label: string;
  source: VerdictFactorSource;
  impact: number;
  detail?: string;
};

export type VerdictAction = "MONITOR" | "ESCALATE" | "BLOCK_WALLET";

export function riskLevelFromScore(score: number): "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" {
  if (score >= 90) return "CRITICAL";
  if (score >= 70) return "HIGH";
  if (score >= 50) return "MEDIUM";
  return "LOW";
}

export function recommendedAction(level: string, blacklisted: boolean): VerdictAction {
  if (blacklisted) return "BLOCK_WALLET";
  if (level === "HIGH" || level === "CRITICAL") return "BLOCK_WALLET";
  if (level === "MEDIUM") return "ESCALATE";
  return "MONITOR";
}

const SIGNAL_LABELS: Array<[string, string]> = [
  ["money_laundering", "Money laundering"],
  ["wash_trading", "Wash trading"],
  ["scam", "Scam behaviour"],
];

export function buildVerdictFactors(result: WalletScanResult): VerdictFactor[] {
  const factors: VerdictFactor[] = [];
  const breakdown = result.details?.breakdown;
  const deepScan = result.details?.deep_scan;

  if (result.blacklisted) {
    factors.push({
      id: "blacklist",
      label: "Blacklist match",
      source: "BLACKLIST",
      impact: 100,
      detail: "Address is on the active blacklist; score override applies.",
    });
  }

  for (const [key, label] of SIGNAL_LABELS) {
    const signal = breakdown?.[key as keyof WalletRiskBreakdown] as
      | { detected?: boolean; confidence?: number; reasons?: string[] }
      | undefined;
    if (signal?.detected) {
      factors.push({
        id: key,
        label,
        source: "HEURISTIC",
        impact: Math.round(Number(signal.confidence || 0) * 100),
        detail: (signal.reasons || []).join(" · ") || undefined,
      });
    }
  }

  const ml = breakdown?.ml_prediction;
  if (ml?.ml_available && Number(ml.ml_score) > 0) {
    factors.push({
      id: "ml",
      label: "ML fraud probability",
      source: "ML",
      impact: Math.round(Number(ml.ml_score)),
      detail: `Confidence ${(Number(ml.ml_confidence || 0) * 100).toFixed(0)}%${
        ml.ml_threshold ? ` · decision threshold ${(Number(ml.ml_threshold) * 100).toFixed(0)}%` : ""
      }`,
    });
  }

  if (deepScan) {
    const cycles = deepScan.cycles?.length ?? 0;
    const indicators = Object.entries(deepScan.risk_indicators || {}).filter(
      ([, value]) => Boolean(value),
    );
    if (cycles > 0) {
      factors.push({
        id: "network-cycles",
        label: `${cycles} return cycle${cycles === 1 ? "" : "s"}`,
        source: "NETWORK",
        impact: Math.min(100, 40 + cycles * 15),
        detail: "Funds returning to the origin within a short window.",
      });
    }
    if (indicators.length > 0) {
      factors.push({
        id: "network-indicators",
        label: `${indicators.length} network indicator${indicators.length === 1 ? "" : "s"}`,
        source: "NETWORK",
        impact: Math.min(90, 35 + indicators.length * 12),
        detail: indicators.map(([key]) => key.replace(/_/g, " ")).join(" · "),
      });
    }
  }

  const divergence = Math.abs(
    Number(result.stored_risk_score || 0) - Number(result.risk_score || 0),
  );
  if (divergence > 20) {
    factors.push({
      id: "divergence",
      label: "Stored/model divergence",
      source: "STORED",
      impact: Math.min(100, Math.round(divergence)),
      detail: `Stored ${Number(result.stored_risk_score).toFixed(1)} vs model ${Number(
        result.risk_score,
      ).toFixed(1)} — stored-only signal retained.`,
    });
  }

  return factors.sort(
    (left, right) => right.impact - left.impact || left.id.localeCompare(right.id),
  );
}

export function hasDivergence(result: WalletScanResult | null | undefined): boolean {
  if (!result) return false;
  return Math.abs(Number(result.stored_risk_score || 0) - Number(result.risk_score || 0)) > 20;
}

export function formatEth(value: number | null | undefined, digits = 4): string {
  const numeric = Number(value || 0);
  if (!Number.isFinite(numeric)) return "0";
  const absolute = Math.abs(numeric);
  if (absolute >= 1000) return numeric.toFixed(0);
  if (absolute >= 1) return numeric.toFixed(digits);
  if (absolute === 0) return "0";
  return numeric.toFixed(Math.min(8, digits + 3));
}

export function formatPercent(value: number, digits = 1): string {
  return `${(Number(value || 0) * 100).toFixed(digits)}%`;
}