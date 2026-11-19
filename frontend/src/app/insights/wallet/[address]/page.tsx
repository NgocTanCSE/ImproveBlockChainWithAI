"use client";

export const dynamic = "force-dynamic";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  Link2,
  Wallet,
  ChevronRight,
  ArrowUpRight,
  ArrowDownLeft,
  Brain,
  ShieldCheck,
  AlertTriangle,
  Loader2,
  Database,
  Globe,
} from "lucide-react";
import {
  fetchWalletConnections,
  fetchWalletStats,
  fetchWalletTransactionHistory,
  formatEthValue,
  analyzeAddress,
} from "@/lib/api";
import { fetchAPI } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
import { Readout } from "@/components/ui/readout";
import { Hazbar } from "@/components/ui/hazbar";
import { Empty } from "@/components/ui/empty";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import WalletNetworkGraph from "@/components/wallet-network-graph";
import {
  Radar,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  ResponsiveContainer,
} from "recharts";

function shortAddress(address: string): string {
  if (!address) return "-";
  if (address.length <= 14) return address;
  return `${address.slice(0, 8)}...${address.slice(-6)}`;
}

export default function WalletInsightPage() {
  return (
    <Suspense fallback={<InsightFallback title="Wallet Drill-down" />}>
      <WalletInsightContent />
    </Suspense>
  );
}

function WalletInsightContent() {
  const params = useParams<{ address: string }>();
  const searchParams = useSearchParams();
  const address = decodeURIComponent(params.address || "").toLowerCase();

  const chain = searchParams.get("chain") || "ethereum";
  const feature = searchParams.get("feature") || "0";
  const router = useRouter();

  const contextQuery = `?${new URLSearchParams({ feature, chain }).toString()}`;

  const [chainData, setChainData] = useState<any>(null);
  const [chainLoading, setChainLoading] = useState(false);

  const { data: stats, isLoading: statsLoading } = useQuery({
    queryKey: ["walletInsightStats", address, chain],
    queryFn: () => fetchWalletStats(address),
    enabled: !!address,
  });

  const { data: txs, isLoading: txLoading } = useQuery({
    queryKey: ["walletInsightTx", address, chain],
    queryFn: () => fetchWalletTransactionHistory(address, 50),
    enabled: !!address,
  });

  const { data: connections, isLoading: connLoading } = useQuery({
    queryKey: ["walletInsightConnections", address, chain],
    queryFn: () => fetchWalletConnections(address),
    enabled: !!address,
  });

  const { data: aiAnalysis, isLoading: aiLoading } = useQuery({
    queryKey: ["walletAIAnalysis", address, chain],
    queryFn: () => analyzeAddress(address),
    enabled: !!address,
  });

  async function fetchChainData() {
    if (chainData) return;
    setChainLoading(true);
    try {
      const res = await fetchAPI(
        `${process.env.NEXT_PUBLIC_API_URL || "/api"}/diagnostics/chain/${address}`,
      );
      if (!res.ok) throw new Error("Failed to fetch chain data");
      setChainData(await res.json());
    } catch (err) {
      console.error(err);
    } finally {
      setChainLoading(false);
    }
  }

  const riskScore = aiAnalysis?.risk_score ?? stats?.wallet_info?.risk_score ?? 0;

  return (
    <div className="flex min-h-[100dvh] flex-col gap-[var(--zone-gap)] bg-canvas p-3 text-phosphor md:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[0.58rem] uppercase tracking-[0.08em]">
        <div className="flex items-center gap-1.5 text-ghost">
          <Link
            href={`/reporting/dashboard${contextQuery}`}
            className="flex items-center gap-1 text-ghost transition-colors hover:text-hazard"
          >
            <ShieldCheck className="h-3 w-3" /> Sentinel
          </Link>
          <ChevronRight className="h-3 w-3" />
          <span className="text-dim">Wallet Intelligence</span>
        </div>
        <Link
          href={`/reporting/dashboard${contextQuery}`}
          className="inline-flex items-center gap-1.5 text-ghost transition-colors hover:text-phosphor"
        >
          <ArrowLeft className="h-3 w-3" /> Back to context
        </Link>
      </div>

      <Zone label="WALLET IDENTITY" meta={<Badge variant="live">Active</Badge>}>
        <ZoneBody className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center border border-frame bg-deck">
              <Wallet className="h-5 w-5 text-dim" strokeWidth={1.5} />
            </div>
            <div className="min-w-0">
              <p className="truncate font-mono text-[0.8rem] text-phosphor">{address || "—"}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <Badge variant="outline">
                  <Globe className="h-3 w-3" />
                  {chain.toUpperCase()}
                </Badge>
                <Badge variant="outline">{stats?.account_status?.toUpperCase() || "UNKNOWN"}</Badge>
              </div>
            </div>
          </div>

          <div className="w-full max-w-xs lg:w-56">
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">
                AI risk score
              </span>
              <Readout
                value={typeof riskScore === "number" ? riskScore.toFixed(1) : "0.0"}
                unit="%"
                tone={riskScore > 80 ? "hazard" : riskScore > 50 ? "dim" : "default"}
              />
            </div>
            <Hazbar value={Number(riskScore) || 0} className="mt-1.5" />
          </div>
        </ZoneBody>
      </Zone>

      <ZoneGrid cols={4} className="grid-cols-2 lg:grid-cols-4">
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Balance</span>
          <Readout
            value={statsLoading ? "—" : formatEthValue(stats?.eth_balance ?? 0)}
            unit="ETH"
            className="mt-1.5"
          />
        </ZoneCell>
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Total volume</span>
          <Readout
            value={statsLoading ? "—" : formatEthValue((stats?.eth_sent ?? 0) + (stats?.eth_received ?? 0))}
            unit="ETH"
            tone="dim"
            className="mt-1.5"
          />
        </ZoneCell>
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Transactions</span>
          <Readout
            value={statsLoading ? "—" : String(stats?.total_transactions ?? 0)}
            tone="dim"
            className="mt-1.5"
          />
        </ZoneCell>
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Detections</span>
          <Readout
            value={aiLoading ? "—" : String(aiAnalysis?.detection_count ?? 0)}
            tone="hazard"
            className="mt-1.5"
          />
        </ZoneCell>
      </ZoneGrid>

      <Tabs defaultValue="transactions" className="w-full">
        <TabsList className="w-full justify-start">
          <TabsTrigger value="transactions">Transactions</TabsTrigger>
          <TabsTrigger value="connections">Connection Graph</TabsTrigger>
          <TabsTrigger value="ai">AI Deep Scan</TabsTrigger>
          <TabsTrigger value="rpc" onClick={() => void fetchChainData()}>
            Raw Chain Data
          </TabsTrigger>
        </TabsList>

        <TabsContent value="transactions">
          <Zone label="TRANSFERS" meta={<Badge variant="outline">{txs?.length ?? 0} ROWS</Badge>}>
            <ZoneBody className="p-0">
              {txLoading ? (
                <div className="flex items-center justify-center py-16">
                  <Loader2 className="h-6 w-6 animate-spin text-dim" />
                </div>
              ) : txs && txs.length > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Movement</TableHead>
                      <TableHead>Counterparty</TableHead>
                      <TableHead className="text-right">Value</TableHead>
                      <TableHead className="text-right">Block time</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {txs.map((tx: any) => (
                      <TableRow key={tx.tx_hash}>
                        <TableCell>
                          <span className="inline-flex items-center gap-1.5 font-mono text-[0.6rem] uppercase text-dim">
                            {tx.direction === "out" ? (
                              <ArrowUpRight className="h-3.5 w-3.5 text-hazard" />
                            ) : (
                              <ArrowDownLeft className="h-3.5 w-3.5 text-dim" />
                            )}
                            {tx.direction === "out" ? "Send" : "Recv"}
                          </span>
                        </TableCell>
                        <TableCell className="font-mono text-ghost">
                          <Link
                            href={`/insights/wallet/${tx.counterparty}${contextQuery}`}
                            className="transition-colors hover:text-hazard"
                          >
                            {tx.counterparty}
                          </Link>
                        </TableCell>
                        <TableCell className="text-right font-mono font-bold text-phosphor">
                          {formatEthValue(tx.value_eth)}
                        </TableCell>
                        <TableCell className="text-right font-mono text-[0.6rem] text-dim">
                          {new Date(tx.timestamp).toLocaleString()}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <Empty message="No transactions found for this address" />
              )}
            </ZoneBody>
          </Zone>
        </TabsContent>

        <TabsContent value="connections">
          <div className="grid grid-cols-1 gap-[var(--zone-gap)] lg:grid-cols-12">
            <Zone label="FLOW GRAPH" className="lg:col-span-8">
              <ZoneBody className="flex min-h-[420px] flex-col items-center justify-center">
                <p className="mb-2 font-mono text-[0.6rem] uppercase tracking-[0.08em] text-ghost">
                  Multi-hop flow mapping // {connections?.connections?.length || 0} counterparties
                </p>
                <div className="h-[380px] w-full">
                  <WalletNetworkGraph
                    centerAddress={address}
                    connections={connections?.connections || []}
                    onNodeClick={(addr) => router.push(`/insights/wallet/${addr}${contextQuery}`)}
                  />
                </div>
              </ZoneBody>
            </Zone>

            <Zone label="COUNTERPARTY MIX" className="lg:col-span-4">
              <ZoneBody className="max-h-[420px] overflow-y-auto p-0">
                {connLoading ? (
                  <div className="flex justify-center py-10">
                    <Loader2 className="h-5 w-5 animate-spin text-ghost" />
                  </div>
                ) : connections?.connections?.length ? (
                  connections.connections.map((conn: any, i: number) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => router.push(`/insights/wallet/${conn.address}${contextQuery}`)}
                      className="flex w-full items-center justify-between gap-2 border-b border-hair px-3 py-2 text-left transition-colors last:border-b-0 hover:bg-elev"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <Link2 className="h-3.5 w-3.5 shrink-0 text-ghost" />
                        <div className="min-w-0">
                          <p className="truncate font-mono text-[0.62rem] text-dim">
                            {shortAddress(conn.address)}
                          </p>
                          <p className="font-mono text-[0.55rem] uppercase tracking-[0.06em] text-ghost">
                            {conn.direction} interaction
                          </p>
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-mono text-[0.62rem] font-bold text-phosphor">
                          {conn.tx_count} TX
                        </p>
                        <p className="font-mono text-[0.55rem] text-hazard">
                          {formatEthValue(conn.total_value_eth)}
                        </p>
                      </div>
                    </button>
                  ))
                ) : (
                  <Empty message="No counterparties mapped" />
                )}
              </ZoneBody>
            </Zone>
          </div>
        </TabsContent>

        <TabsContent value="ai">
          <div className="grid gap-[var(--zone-gap)] lg:grid-cols-2">
            <Zone label="BEHAVIORAL ANALYSIS">
              <ZoneBody className="flex flex-col gap-3">
                <div className="flex items-center gap-2 text-dim">
                  <ShieldCheck className="h-4 w-4" />
                  <span className="font-mono text-[0.62rem] uppercase tracking-[0.06em]">
                    Signal profile
                  </span>
                </div>
                <div className="h-[280px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <RadarChart
                      cx="50%"
                      cy="50%"
                      outerRadius="80%"
                      data={[
                        { subject: "Money Laundering", A: (aiAnalysis?.details?.money_laundering?.confidence || 0) * 100 },
                        { subject: "Wash Trading", A: (aiAnalysis?.details?.wash_trading?.confidence || 0) * 100 },
                        { subject: "Scam Activity", A: (aiAnalysis?.details?.scam?.confidence || 0) * 100 },
                        { subject: "Structure Risk", A: (aiAnalysis?.risk_score || 0) * 0.8 },
                        { subject: "Clustering", A: (aiAnalysis?.detection_count || 0) * 20 },
                      ]}
                    >
                      <PolarGrid stroke="var(--frame)" />
                      <PolarAngleAxis dataKey="subject" tick={{ fill: "var(--ghost)", fontSize: 10 }} />
                      <PolarRadiusAxis angle={30} domain={[0, 100]} tick={false} axisLine={false} />
                      <Radar name="Risk Level" dataKey="A" stroke="var(--hazard)" fill="var(--hazard)" fillOpacity={0.18} />
                    </RadarChart>
                  </ResponsiveContainer>
                </div>
                <div className="grid grid-cols-2 gap-px bg-frame">
                  <div className="bg-panel p-2.5">
                    <p className="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
                      Risk confidence
                    </p>
                    <Readout
                      value={(aiAnalysis?.risk_score ?? 0).toFixed(1)}
                      unit="%"
                      tone="hazard"
                      className="mt-1"
                    />
                  </div>
                  <div className="bg-panel p-2.5">
                    <p className="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
                      Detections
                    </p>
                    <Readout value={aiAnalysis?.detection_count || 0} className="mt-1" />
                  </div>
                </div>
              </ZoneBody>
            </Zone>

            <Zone label="NEURAL VERDICT">
              <ZoneBody className="flex flex-col gap-4">
                <div className="flex items-center gap-2 text-dim">
                  <Brain className="h-4 w-4" />
                  <span className="font-mono text-[0.62rem] uppercase tracking-[0.06em]">
                    Model output
                  </span>
                </div>
                <div className="border border-frame bg-deck p-3">
                  <p className="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
                    AI summary
                  </p>
                  <p className="mt-1.5 font-mono text-[0.65rem] leading-relaxed text-dim">
                    &quot;{aiAnalysis?.ai_insight || "Analyzing behavioral signatures against multi-chain clusters. Waiting for scan completion..."}&quot;
                  </p>
                </div>
                <div className="space-y-1.5">
                  <p className="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
                    Heuristic indicators
                  </p>
                  {(aiAnalysis?.details?.money_laundering?.reasons || [])
                    .concat(aiAnalysis?.details?.scam?.reasons || [])
                    .slice(0, 4)
                    .map((reason: string, idx: number) => (
                      <div
                        key={idx}
                        className="flex items-start gap-2 border-l-2 border-hazard-hair bg-hazard-glass px-2.5 py-1.5 font-mono text-[0.6rem] text-hazard"
                      >
                        <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                        {reason}
                      </div>
                    ))}
                  {(aiAnalysis?.details?.money_laundering?.reasons || []).concat(
                    aiAnalysis?.details?.scam?.reasons || [],
                  ).length === 0 && (
                    <div className="flex items-center gap-2 border border-frame bg-deck px-2.5 py-1.5 font-mono text-[0.6rem] text-dim">
                      <ShieldCheck className="h-3 w-3" />
                      No specific heuristic triggers detected.
                    </div>
                  )}
                </div>
              </ZoneBody>
            </Zone>
          </div>
        </TabsContent>

        <TabsContent value="rpc">
          <Zone label="RAW CHAIN DATA" meta={<Badge variant="outline">EVM RPC</Badge>}>
            <ZoneBody>
              {chainLoading ? (
                <div className="flex flex-col items-center justify-center gap-3 py-16">
                  <Loader2 className="h-6 w-6 animate-spin text-dim" />
                  <p className="font-mono text-[0.6rem] uppercase tracking-[0.08em] text-ghost">
                    Querying local EVM node...
                  </p>
                </div>
              ) : chainData ? (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <Database className="h-4 w-4 text-dim" />
                    <span className="font-mono text-[0.6rem] uppercase tracking-[0.06em] text-dim">
                      Live blockchain node payload
                    </span>
                  </div>
                  <pre className="max-h-[560px] overflow-auto border border-frame bg-deck p-3 font-mono text-[0.62rem] leading-relaxed text-dim">
                    {JSON.stringify(chainData, null, 2)}
                  </pre>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
                  <Database className="h-8 w-8 text-ghost" strokeWidth={1.25} />
                  <p className="max-w-sm font-mono text-[0.62rem] uppercase leading-relaxed tracking-[0.06em] text-ghost">
                    Query live on-chain balance, nonce, and telemetry directly from the Anvil node.
                  </p>
                  <Button variant="outline" size="sm" onClick={() => void fetchChainData()}>
                    Query Node RPC
                  </Button>
                </div>
              )}
            </ZoneBody>
          </Zone>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function InsightFallback({ title }: { title: string }) {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-canvas text-ghost">
      <div className="flex flex-col items-center gap-3">
        <Loader2 className="h-6 w-6 animate-spin text-dim" />
        <p className="font-mono text-[0.6rem] uppercase tracking-[0.08em]">{title} initializing...</p>
      </div>
    </div>
  );
}