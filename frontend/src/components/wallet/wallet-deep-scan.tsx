"use client";

import { useMemo } from "react";
import {
  Activity,
  AlertTriangle,
  Brain,
  Clock3,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sigma,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";

import type { WalletNetwork, WalletRiskHistoryItem, WalletScanResult } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatEth, formatPercent } from "./wallet-analytics";

type WalletDeepScanProps = {
  result: WalletScanResult | null;
  history: WalletRiskHistoryItem[];
  network?: WalletNetwork | null;
  loading?: boolean;
  scanning?: boolean;
  onRescan: () => void;
};

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

function signalReasons(signal: { reasons?: string[] } | undefined): string[] {
  return (signal?.reasons || []).filter(Boolean);
}

/** DeepScanService stores raw wei; convert once at the display boundary. */
function weiToEth(value: number | string | null | undefined): string {
  return formatEth(Number(value || 0) / 1_000_000_000_000_000_000, 2);
}

function AgentColumn({
  title,
  signal,
}: {
  title: string;
  signal: { detected?: boolean; confidence?: number; reasons?: string[] } | undefined;
}) {
  const reasons = signalReasons(signal);
  return (
    <div className="wallet-card">
      <header className="flex items-center justify-between gap-2 border-b border-frame px-4 py-2.5">
        <span className="wallet-section-title">{title}</span>
        <Badge variant={signal?.detected ? "high" : "outline"}>
          {signal?.detected ? `Hit ${formatPercent(Number(signal.confidence || 0), 0)}` : "Clear"}
        </Badge>
      </header>
      <div className="max-h-48 space-y-1.5 overflow-y-auto p-3">
        {reasons.length ? (
          reasons.map((reason, index) => (
            <p
              key={index}
              className={`border-l-2 px-2.5 py-1.5 text-[12px] leading-relaxed ${
                signal?.detected
                  ? "border-hazard-hair bg-hazard-glass text-hazard"
                  : "border-frame bg-panel text-dim"
              }`}
            >
              {reason}
            </p>
          ))
        ) : (
          <p className="text-[12px] text-ghost">No reasons returned by this agent.</p>
        )}
      </div>
    </div>
  );
}

function MiniStat({ label, value, tone = "default" }: { label: string; value: string; tone?: "default" | "hazard" }) {
  return (
    <div className="wallet-card px-3.5 py-3">
      <p className="wallet-label">{label}</p>
      <p
        className={`mt-1.5 font-mono text-[22px] font-bold leading-none tracking-[-0.03em] ${
          tone === "hazard" ? "text-hazard" : "text-phosphor"
        }`}
      >
        {value}
      </p>
    </div>
  );
}

export function WalletDeepScan({
  result,
  history,
  network = null,
  loading = false,
  scanning = false,
  onRescan,
}: WalletDeepScanProps) {
  const breakdown = result?.details?.breakdown;
  const deepScan = result?.details?.deep_scan;
  const modelHealth = result?.model_health;

  const indicators = useMemo(
    () => Object.entries(deepScan?.risk_indicators || {}).filter(([, value]) => Boolean(value)),
    [deepScan],
  );
  const cycleCount = deepScan?.cycles?.length ?? 0;

  // Prefer the multi-hop graph when it is loaded: risky-node share, cycles,
  // hubs, bridges, pass-through and blacklisted neighbours are the signals an
  // analyst actually sees on the Flow Graph tab. The deep-scan proxy is only a
  // fallback for when the network query has not resolved yet.
  const graphRisk = useMemo(() => {
    if (!network) return null;
    const { stats, analysis } = network;
    const riskyShare = stats.nodes > 0 ? (stats.risky_nodes / stats.nodes) * 35 : 0;
    const score =
      riskyShare +
      analysis.cycles.length * 15 +
      analysis.hubs.length * 8 +
      analysis.bridges.length * 5 +
      analysis.pass_through.length * 12 +
      (stats.blacklisted_nodes > 0 ? 20 : 0);
    return Math.max(0, Math.min(100, score));
  }, [network]);

  const networkRisk =
    graphRisk ?? (deepScan ? Math.min(100, cycleCount * 20 + indicators.length * 15) : 0);

  const radarData = useMemo(
    () => [
      {
        subject: "Laundering",
        value: Number(breakdown?.money_laundering?.confidence || 0) * 100,
      },
      {
        subject: "Wash trade",
        value: Number(breakdown?.wash_trading?.confidence || 0) * 100,
      },
      {
        subject: "Scam",
        value: Number(breakdown?.scam?.confidence || 0) * 100,
      },
      {
        subject: "ML fraud",
        value: Number(breakdown?.ml_prediction?.ml_score || 0),
      },
      { subject: "Network", value: networkRisk },
    ],
    [breakdown, networkRisk],
  );

  const historyData = useMemo(
    () =>
      history.map((item, index) => ({
        index: index + 1,
        score: Number(item.score || 0),
        label: item.assessed_at ? new Date(item.assessed_at).toLocaleString() : `#${index + 1}`,
        level: item.risk_level,
      })),
    [history],
  );

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-16">
        <Loader2 className="h-4 w-4 animate-spin text-dim" />
        <p className="text-[13px] text-dim">Running multi-agent scan…</p>
      </div>
    );
  }

  if (!result || result.status === "never_scanned") {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-16 text-center">
        <Brain className="h-8 w-8 text-ghost" strokeWidth={1.25} />
        <p className="max-w-sm text-[13px] leading-relaxed text-dim">
          No assessment stored for this wallet. Run the local multi-agent engine to generate real signals.
        </p>
        <Button variant="outline" size="sm" onClick={onRescan} disabled={scanning}>
          {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Run AI scan
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border border-frame bg-deck px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11.5px] text-ghost">
          <Badge variant={result.stale ? "medium" : "outline"}>
            {result.stale ? "Stale" : result.cached ? "Cached" : "Fresh"}
          </Badge>
          <span className="text-[12px] text-dim">{result.model || "No model"}</span>
          <span>·</span>
          <span>{result.feature_count} features</span>
          <span>·</span>
          <span>Assessed {formatDate(result.assessed_at)}</span>
          {modelHealth?.version_mismatch && <Badge variant="medium">Model drift</Badge>}
        </div>
        <Button variant="outline" size="sm" onClick={onRescan} disabled={scanning}>
          {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          {scanning ? "Scanning" : "Re-scan"}
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="wallet-card lg:col-span-5">
          <header className="flex items-center gap-2 border-b border-frame px-4 py-2.5">
            <Activity className="h-4 w-4 text-dim" />
            <span className="wallet-section-title">Signal profile</span>
          </header>
          <div className="h-[270px] w-full p-2">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart cx="50%" cy="50%" outerRadius="72%" data={radarData}>
                <PolarGrid stroke="var(--frame)" />
                <PolarAngleAxis
                  dataKey="subject"
                  tick={{ fill: "var(--dim)", fontSize: 11, fontFamily: "var(--font-sans)" }}
                />
                <PolarRadiusAxis angle={30} domain={[0, 100]} tick={false} axisLine={false} />
                <Radar
                  name="Risk signal"
                  dataKey="value"
                  stroke="var(--hazard)"
                  fill="var(--hazard)"
                  fillOpacity={0.18}
                  isAnimationActive={false}
                />
              </RadarChart>
            </ResponsiveContainer>
          </div>
          <p className="border-t border-frame px-2.5 py-1.5 font-mono text-[11px] leading-relaxed text-ghost">
            Source per axis: agent confidence × 100 · ML fraud = model score · Network = graph risk
            (risky node share + cycles + hubs + bridges + pass-through + blacklisted); the deep-scan
            proxy is the fallback while the graph loads.
          </p>
        </div>

        <div className="flex flex-col gap-4 lg:col-span-7">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <MiniStat
              label="Headline"
              value={`${result.headline_score.toFixed(1)}%`}
              tone={result.headline_score >= 70 ? "hazard" : "default"}
            />
            <MiniStat label="Confidence" value={formatPercent(result.confidence, 0)} />
            <MiniStat label="Transfers analysed" value={String(result.transaction_count)} />
            <MiniStat
              label="Detections"
              value={String(result.detection_count)}
              tone={result.detection_count ? "hazard" : "default"}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="wallet-card p-4">
              <div className="flex items-center gap-2">
                <Sigma className="h-4 w-4 text-dim" />
                <p className="wallet-section-title">Model</p>
              </div>
              <div className="mt-3 space-y-2 text-[12.5px]">
                <p className="flex justify-between gap-2">
                  <span className="text-ghost">Version</span>
                  <span className="text-right text-phosphor">{result.model || "—"}</span>
                </p>
                <p className="flex justify-between gap-2">
                  <span className="text-ghost">Features</span>
                  <span className="font-mono text-phosphor">{result.feature_count}</span>
                </p>
                <p className="flex justify-between gap-2">
                  <span className="text-ghost">ML contribution</span>
                  <span className="font-mono text-phosphor">
                    {Number(result.details?.contributions?.ml || 0).toFixed(2)}
                  </span>
                </p>
                <p className="flex justify-between gap-2">
                  <span className="text-ghost">Heuristic contribution</span>
                  <span className="font-mono text-phosphor">
                    {Number(result.details?.contributions?.heuristic || 0).toFixed(2)}
                  </span>
                </p>
                <p className="flex justify-between gap-2">
                  <span className="text-ghost">Threshold</span>
                  <span className="font-mono text-phosphor">
                    {formatPercent(Number(modelHealth?.decision_threshold || 0), 0)}
                  </span>
                </p>
              </div>
            </div>

            <div className="wallet-card p-4">
              <div className="flex items-center gap-2">
                <Brain className="h-4 w-4 text-dim" />
                <p className="wallet-section-title">ML signal</p>
                {!breakdown?.ml_prediction?.ml_available && <Badge variant="outline">Heuristic only</Badge>}
              </div>
              <div className="mt-3 space-y-2 text-[12.5px]">
                <p className="flex justify-between gap-2">
                  <span className="text-ghost">Fraud probability</span>
                  <span className="font-mono text-phosphor">
                    {Number(breakdown?.ml_prediction?.ml_score || 0).toFixed(1)}%
                  </span>
                </p>
                <p className="flex justify-between gap-2">
                  <span className="text-ghost">Confidence</span>
                  <span className="font-mono text-phosphor">
                    {formatPercent(Number(breakdown?.ml_prediction?.ml_confidence || 0), 0)}
                  </span>
                </p>
                <p className="flex justify-between gap-2">
                  <span className="text-ghost">Probability</span>
                  <span className="font-mono text-phosphor">
                    {formatPercent(Number(breakdown?.ml_prediction?.ml_probability || 0), 1)}
                  </span>
                </p>
                <p className="text-[11.5px] leading-relaxed text-ghost">
                  {breakdown?.ml_prediction?.ml_reason || "Model unavailable."}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <AgentColumn title="Money laundering" signal={breakdown?.money_laundering} />
        <AgentColumn title="Wash trading" signal={breakdown?.wash_trading} />
        <AgentColumn title="Scam" signal={breakdown?.scam} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="wallet-card lg:col-span-5">
          <header className="flex items-center gap-2 border-b border-frame px-4 py-2.5">
            <Clock3 className="h-4 w-4 text-dim" />
            <span className="wallet-section-title">Assessment history</span>
            <Badge variant="outline" className="ml-auto">
              {history.length}
            </Badge>
          </header>
          <div className="p-3">
            {historyData.length >= 2 ? (
              <div className="h-[180px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={historyData} margin={{ top: 6, right: 8, bottom: 0, left: -22 }}>
                    <CartesianGrid stroke="var(--frame)" strokeDasharray="2 4" />
                    <XAxis
                      dataKey="index"
                      stroke="var(--ghost)"
                      tick={{ fontSize: 10, fontFamily: "var(--font-mono)" }}
                    />
                    <YAxis
                      domain={[0, 100]}
                      stroke="var(--ghost)"
                      tick={{ fontSize: 10, fontFamily: "var(--font-mono)" }}
                    />
                    <RechartsTooltip
                      contentStyle={{
                        background: "var(--canvas)",
                        border: "1px solid var(--frame)",
                        borderRadius: 0,
                        fontFamily: "var(--font-mono)",
                        fontSize: 11,
                        color: "var(--dim)",
                      }}
                      formatter={(value: number) => [`${Number(value).toFixed(1)}%`, "score"]}
                    />
                    <Line
                      type="stepAfter"
                      dataKey="score"
                      stroke="var(--hazard)"
                      strokeWidth={1.5}
                      dot={{ r: 2 }}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="py-10 text-center text-[12.5px] text-ghost">
                At least two assessments are needed for a trend.
              </p>
            )}
          </div>
        </div>

        <div className="wallet-card lg:col-span-7">
          <header className="flex items-center gap-2 border-b border-frame px-4 py-2.5">
            {cycleCount > 0 ? (
              <AlertTriangle className="h-4 w-4 text-hazard" />
            ) : (
              <ShieldCheck className="h-4 w-4 text-dim" />
            )}
            <span className="wallet-section-title">Deep scan</span>
            <Badge variant={deepScan ? "outline" : "medium"} className="ml-auto">
              {deepScan ? `${cycleCount} cycle${cycleCount === 1 ? "" : "s"}` : "Not run"}
            </Badge>
          </header>
          <div className="space-y-3 p-4">
            {deepScan ? (
              <>
                {cycleCount > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-[12px]">
                      <thead>
                        <tr className="border-b border-frame text-left text-[11.5px] text-ghost">
                          <th className="pb-2 pr-3 font-medium">Counterparty</th>
                          <th className="pb-2 pr-3 font-medium">Time gap</th>
                          <th className="pb-2 text-right font-medium">Value</th>
                        </tr>
                      </thead>
                      <tbody>
                        {deepScan.cycles?.slice(0, 6).map((cycle, index) => (
                          <tr key={index} className="border-b border-hair last:border-b-0">
                            <td className="max-w-[180px] truncate py-2 pr-3 font-mono text-dim">
                              {cycle.counterparty || "—"}
                            </td>
                            <td className="py-2 pr-3 text-ghost">
                              {cycle.time_diff_seconds != null
                                ? `${Math.round(Number(cycle.time_diff_seconds))}s`
                                : "—"}
                            </td>
                            <td className="py-2 text-right font-mono text-phosphor">
                              {cycle.value != null ? `${weiToEth(cycle.value)} ETH` : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-[12.5px] text-ghost">No return cycles detected in the window.</p>
                )}

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <p className="wallet-label">Trace-back sources</p>
                    <div className="mt-2 space-y-1.5 text-[12px]">
                      {(deepScan.trace_back?.primary_sources || []).slice(0, 5).map(([address, value], index) => (
                        <p key={`${address}-${index}`} className="flex justify-between gap-2">
                          <span className="truncate font-mono text-dim">{address}</span>
                          <span className="shrink-0 font-mono text-phosphor">{`${weiToEth(value)} ETH`}</span>
                        </p>
                      ))}
                      {(deepScan.trace_back?.primary_sources || []).length === 0 && (
                        <p className="text-ghost">No primary sources traced.</p>
                      )}
                    </div>
                  </div>
                  <div>
                    <p className="wallet-label">Risk indicators</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {indicators.length ? (
                        indicators.map(([key]) => (
                          <Badge key={key} variant="high">
                            {key.replace(/_/g, " ")}
                          </Badge>
                        ))
                      ) : (
                        <span className="text-[12px] text-ghost">None</span>
                      )}
                    </div>
                  </div>
                </div>

                {deepScan.summary && (
                  <p className="border-l-2 border-frame bg-panel px-3 py-2 text-[12px] leading-relaxed text-dim">
                    {deepScan.summary}
                  </p>
                )}
              </>
            ) : (
              <p className="py-8 text-center text-[12.5px] text-ghost">
                Deep scan did not run for this assessment.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default WalletDeepScan;