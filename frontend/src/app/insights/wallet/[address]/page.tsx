"use client";

export const dynamic = "force-dynamic";

import { Suspense, useState, useEffect } from "react";
import Link from "next/link";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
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
  Search,
  Globe
} from "lucide-react";
import { fetchWalletConnections, fetchWalletStats, fetchWalletTransactionHistory, formatEthValue, analyzeAddress } from "@/lib/api";
import { fetchAPI } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import WalletNetworkGraph from "@/components/wallet-network-graph";
import {
  Radar,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  Cell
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
      const res = await fetchAPI(`${process.env.NEXT_PUBLIC_API_URL || "/api"}/diagnostics/chain/${address}`);
      if (!res.ok) throw new Error("Failed to fetch chain data");
      setChainData(await res.json());
    } catch (err) {
      console.error(err);
    } finally {
      setChainLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-canvas text-phosphor p-6 selection:bg-elev">
      <div className="max-w-7xl mx-auto space-y-8">

        {}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm text-phosphor">
            <Link href={`/reporting/dashboard${contextQuery}`} className="hover:text-dim transition-colors flex items-center gap-1">
              <ShieldCheck className="h-4 w-4" /> Sentinel Dashboard
            </Link>
            <ChevronRight className="h-4 w-4" />
            <span className="text-dim font-medium">Wallet Intelligence</span>
          </div>
          <Link href={`/reporting/dashboard${contextQuery}`} className="inline-flex items-center gap-2 text-sm font-medium text-ghost hover:text-phosphor transition-all">
            <ArrowLeft className="h-4 w-4" /> Back to Context
          </Link>
        </div>

        {}
        <header className="relative overflow-hidden rounded-none border border-hair bg-panel p-8  ">
          <div className="absolute inset-0 bg-hair pointer-events-none" />

          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
            <div className="flex items-center gap-6">
              <div className="flex h-20 w-20 items-center justify-center rounded-none bg-elev    ">
                <Wallet className="h-10 w-10 text-canvas" />
              </div>
              <div>
                <h1 className="text-3xl font-bold tracking-tight text-phosphor font-mono">{address}</h1>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <Badge className="bg-elev text-dim border-hair px-3 py-1 text-[10px] font-bold uppercase tracking-widest">Active Identity</Badge>
                  <div className="flex items-center gap-2 rounded-none border border-hair bg-elev px-3 py-1 text-xs text-ghost">
                    <Globe className="h-3.5 w-3.5" /> {chain.toUpperCase()} NETWORK
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-8 lg:border-l lg:border-hair lg:pl-8">
              <div className="text-center">
                <p className="text-[10px] font-bold text-phosphor uppercase tracking-[0.2em] mb-1">AI Risk Score</p>
                <div className={`text-5xl font-black tracking-tighter ${
                  (aiAnalysis?.risk_score ?? 0) > 80 ? "text-hazard" : (aiAnalysis?.risk_score ?? 0) > 50 ? "text-dim" : "text-dim"
                }`}>
                  {aiAnalysis?.risk_score?.toFixed(0) ?? stats?.wallet_info?.risk_score?.toFixed(0) ?? "0"}%
                </div>
              </div>
              <div className="hidden sm:block">
                <p className="text-[10px] font-bold text-phosphor uppercase tracking-[0.2em] mb-1">Status</p>
                <Badge variant="outline" className="border-hair text-dim px-4 py-1.5 rounded-none font-bold">
                  {stats?.account_status?.toUpperCase() || "UNKNOWN"}
                </Badge>
              </div>
            </div>
          </div>
        </header>

        {}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <MetricCard title="Balance" value={statsLoading ? "..." : formatEthValue(stats?.eth_balance ?? 0)} tone="teal" />
          <MetricCard title="Total Volume" value={statsLoading ? "..." : formatEthValue((stats?.eth_sent ?? 0) + (stats?.eth_received ?? 0))} tone="slate" />
          <MetricCard title="Inbound Tx" value={statsLoading ? "..." : String(stats?.total_transactions ?? 0)} tone="slate" />
          <MetricCard title="Detections" value={aiLoading ? "..." : String(aiAnalysis?.detection_count ?? 0)} tone={(aiAnalysis?.risk_score ?? 0) > 50 ? "amber" : "slate"} />
        </div>

        {}
        <Tabs defaultValue="transactions" className="w-full">
          <TabsList className="w-full justify-start h-auto p-1 bg-elev border border-hair rounded-none mb-6  overflow-x-auto flex-nowrap no-scrollbar">
            <TabsTrigger value="transactions" className="rounded-none px-6 py-2.5 data-[state=active]:bg-hazard-glass data-[state=active]:text-phosphor font-bold text-xs uppercase tracking-widest transition-all">
              Transactions
            </TabsTrigger>
            <TabsTrigger value="connections" className="rounded-none px-6 py-2.5 data-[state=active]:bg-hazard-glass data-[state=active]:text-phosphor font-bold text-xs uppercase tracking-widest transition-all">
              Connection Graph
            </TabsTrigger>
            <TabsTrigger value="ai" className="rounded-none px-6 py-2.5 data-[state=active]:bg-hazard-glass data-[state=active]:text-phosphor font-bold text-xs uppercase tracking-widest transition-all">
              AI Deep Scan
            </TabsTrigger>
            <TabsTrigger value="rpc" onClick={() => void fetchChainData()} className="rounded-none px-6 py-2.5 data-[state=active]:bg-hazard-glass data-[state=active]:text-phosphor font-bold text-xs uppercase tracking-widest transition-all">
              Raw Chain Data
            </TabsTrigger>
          </TabsList>

          <TabsContent value="transactions" className="mt-0   ">
            <Card className="bg-elev border-hair rounded-none overflow-hidden  ">
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-panel text-phosphor border-b border-hair">
                      <tr>
                        <th className="px-8 py-5 font-bold uppercase tracking-widest text-[10px]">Movement</th>
                        <th className="px-8 py-5 font-bold uppercase tracking-widest text-[10px]">Counterparty</th>
                        <th className="px-8 py-5 font-bold uppercase tracking-widest text-[10px]">Value</th>
                        <th className="px-8 py-5 font-bold uppercase tracking-widest text-[10px]">Block Time</th>
                      </tr>
                    </thead>
                    <tbody className="border-t-2 border-hair bg-elev">
                      {txLoading ? (
                         <tr><td colSpan={4} className="px-8 py-20 text-center"><Loader2 className="h-8 w-8  mx-auto text-dim" /></td></tr>
                      ) : txs && txs.length > 0 ? (
                        txs.map((tx: any, i: number) => (
                          <tr key={tx.tx_hash} className="group hover:bg-elev transition-all ">
                            <td className="px-8 py-5">
                              {tx.direction === "out"
                                ? <div className="flex items-center gap-3 text-ghost font-bold"><div className="h-8 w-8 rounded-none bg-elev flex items-center justify-center group-hover:bg-elev"><ArrowUpRight className="h-4 w-4" /></div> SEND</div>
                                : <div className="flex items-center gap-3 text-dim font-bold"><div className="h-8 w-8 rounded-none bg-elev flex items-center justify-center group-hover:bg-elev/15"><ArrowDownLeft className="h-4 w-4" /></div> RECEIVE</div>
                              }
                            </td>
                            <td className="px-8 py-5">
                              <Link href={`/insights/wallet/${tx.counterparty}${contextQuery}`} className="font-mono text-xs text-ghost hover:text-dim transition-colors">
                                {tx.counterparty}
                              </Link>
                            </td>
                            <td className="px-8 py-5 font-black text-phosphor text-base">
                              {formatEthValue(tx.value_eth)}
                            </td>
                            <td className="px-8 py-5 text-phosphor text-xs font-medium">
                              {new Date(tx.timestamp).toLocaleString()}
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr><td colSpan={4} className="px-8 py-20 text-center text-phosphor italic">No transactions found for this address.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="connections" className="mt-0   ">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8">
                <Card className="bg-elev border-hair rounded-none p-12 min-h-[500px] flex items-center justify-center ">
                   <div className="text-center max-w-sm">
                      <div className="relative mb-8 mx-auto w-24 h-24">
                        <div className="absolute inset-0 bg-hazard-glass/15 rounded-none " />
                        <div className="relative flex h-24 w-24 items-center justify-center rounded-none bg-elev border border-hair">
                           <Brain className="h-10 w-10 text-dim" />
                        </div>
                      </div>
                      <h3 className="text-xl font-bold text-phosphor mb-2">Analyzing Multi-hop Flows</h3>
                      <p className="text-sm text-ghost leading-relaxed">AI is mapping the hidden relationships between this address and {connections?.connections?.length || 0} unique counterparties.</p>

                      <div className="mt-8 w-full h-[400px]">
                         <WalletNetworkGraph
                            centerAddress={address}
                            connections={connections?.connections || []}
                            onNodeClick={(addr) => router.push(`/insights/wallet/${addr}${contextQuery}`)}
                         />
                      </div>
                   </div>
                </Card>
              </div>
              <div className="lg:col-span-4 space-y-4">
                <h3 className="text-xs font-bold text-phosphor uppercase tracking-[0.2em] px-2">Counterparty Risk Mix</h3>
                {connLoading ? (
                  <div className="p-10 text-center"><Loader2 className="h-6 w-6  mx-auto text-ghost" /></div>
                ) : connections?.connections?.map((conn: any, i: number) => (
                   <div key={i} className="p-4 rounded-none bg-elev border border-hair flex items-center justify-between hover:border-hair transition-all cursor-pointer">
                      <div className="flex items-center gap-3">
                        <div className="h-8 w-8 rounded-none bg-elev flex items-center justify-center text-ghost"><Link2 className="h-3.5 w-3.5" /></div>
                        <div>
                          <p className="text-xs font-mono text-dim">{shortAddress(conn.address)}</p>
                          <p className="text-[10px] text-phosphor uppercase font-bold">{conn.direction} interaction</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-xs font-bold text-phosphor">{conn.tx_count} TX</p>
                        <p className="text-[10px] text-dim font-black">{formatEthValue(conn.total_value_eth)}</p>
                      </div>
                   </div>
                ))}
              </div>
            </div>
          </TabsContent>

          <TabsContent value="ai" className="mt-0   ">
             <div className="grid gap-6 lg:grid-cols-2">
                <Card className="bg-elev border-hair rounded-none p-8 ">
                   <div className="flex items-center gap-4 mb-8 text-dim">
                      <ShieldCheck className="h-8 w-8" />
                      <h3 className="text-xl font-black uppercase tracking-tighter">Behavioral Analysis</h3>
                   </div>

                   <div className="h-[300px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                         <RadarChart cx="50%" cy="50%" outerRadius="80%" data={[
                            { subject: 'Money Laundering', A: (aiAnalysis?.details?.money_laundering?.confidence || 0) * 100, full: 100 },
                            { subject: 'Wash Trading', A: (aiAnalysis?.details?.wash_trading?.confidence || 0) * 100, full: 100 },
                            { subject: 'Scam Activity', A: (aiAnalysis?.details?.scam?.confidence || 0) * 100, full: 100 },
                            { subject: 'Structure Risk', A: (aiAnalysis?.risk_score || 0) * 0.8, full: 100 },
                            { subject: 'Clustering', A: (aiAnalysis?.detection_count || 0) * 20, full: 100 },
                         ]}>
                            <PolarGrid stroke="var(--ghost)" />
                            <PolarAngleAxis dataKey="subject" tick={{ fill: 'var(--ghost)', fontSize: 10 }} />
                            <PolarRadiusAxis angle={30} domain={[0, 100]} tick={false} axisLine={false} />
                            <Radar name="Risk Level" dataKey="A" stroke="var(--dim)" fill="var(--dim)" fillOpacity={0.5} />
                         </RadarChart>
                      </ResponsiveContainer>
                   </div>

                   <div className="mt-8 grid grid-cols-2 gap-4">
                      <div className="p-4 rounded-none bg-elev border border-hair">
                         <p className="text-[10px] font-bold text-phosphor uppercase mb-1">Risk Confidence</p>
                         <p className="text-2xl font-black text-phosphor">{aiAnalysis?.risk_score?.toFixed(1) || 0}%</p>
                      </div>
                      <div className="p-4 rounded-none bg-elev border border-hair">
                         <p className="text-[10px] font-bold text-phosphor uppercase mb-1">Detections</p>
                         <p className="text-2xl font-black text-phosphor">{aiAnalysis?.detection_count || 0}</p>
                      </div>
                   </div>
                </Card>

                <Card className="bg-elev border-hair rounded-none p-8 ">
                   <div className="flex items-center gap-4 mb-8 text-dim">
                      <Brain className="h-8 w-8" />
                      <h3 className="text-xl font-black uppercase tracking-tighter">Neural Verdict</h3>
                   </div>
                   <div className="space-y-6">
                      <div className="p-6 rounded-none bg-panel border border-hair">
                         <p className="text-xs font-bold text-phosphor uppercase tracking-widest mb-2">AI Summary</p>
                         <p className="text-sm text-dim leading-relaxed italic">
                            &quot;{aiAnalysis?.ai_insight || "Analyzing behavioral signatures against multi-chain clusters. Waiting for scan completion..."}&quot;
                         </p>
                      </div>
                      <div className="space-y-3">
                         <h4 className="text-[10px] font-bold text-phosphor uppercase tracking-widest">Heuristic Indicators</h4>
                         {(aiAnalysis?.details?.money_laundering?.reasons || []).concat(aiAnalysis?.details?.scam?.reasons || []).length > 0 ? (
                           (aiAnalysis?.details?.money_laundering?.reasons || []).concat(aiAnalysis?.details?.scam?.reasons || []).slice(0, 4).map((reason: string, idx: number) => (
                             <div key={idx} className="flex items-center gap-3 p-3 rounded-none bg-elev border border-hair text-xs text-hazard">
                                <AlertTriangle className="h-3.5 w-3.5" /> {reason}
                             </div>
                           ))
                         ) : (
                           <div className="flex items-center gap-3 p-3 rounded-none bg-elev border border-hair text-xs text-dim">
                              <ShieldCheck className="h-3.5 w-3.5" /> No specific heuristic triggers detected.
                           </div>
                         )}
                      </div>
                   </div>
                </Card>
             </div>
          </TabsContent>

          <TabsContent value="rpc" className="mt-0   ">
            <Card className="bg-elev border-hair rounded-none p-8 ">
              {chainLoading ? (
                <div className="flex flex-col items-center justify-center py-20 gap-4">
                   <Loader2 className="h-10 w-10  text-dim" />
                   <p className="text-sm font-mono text-phosphor uppercase tracking-widest">Querying Local EVM Node...</p>
                </div>
              ) : chainData ? (
                <div className="space-y-6">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                       <Database className="h-5 w-5 text-dim" />
                       <h3 className="text-lg font-bold text-phosphor">Live Blockchain Node RPC (Anvil / EVM)</h3>
                    </div>
                    <Badge variant="outline" className="border-hair text-dim bg-elev">LIVE NODE ACCESS</Badge>
                  </div>
                  <div className="relative">
                    <div className="absolute top-4 right-4 text-[10px] font-mono text-dim/20">RAW_JSON_BLOCK</div>
                    <pre className="bg-panel p-8 rounded-none border border-hair overflow-auto max-h-[600px] text-xs font-mono text-dim/40 leading-relaxed scrollbar-thin scrollbar-thumb-bg-elevated">
                      {JSON.stringify(chainData, null, 2)}
                    </pre>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-20 gap-6 border-2 border-dashed border-hair rounded-none">
                   <Database className="h-12 w-12 text-ghost" />
                   <p className="text-phosphor text-center max-w-sm italic">Click the button below to query live on-chain balance, nonce, and telemetry directly from the Anvil node RPC.</p>
                   <Button onClick={() => void fetchChainData()} className="bg-elev border border-hair text-dim hover:bg-elev">Query Live Node RPC</Button>
                </div>
              )}
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

function MetricCard({ title, value, tone }: { title: string; value: string; tone: "teal" | "slate" | "amber" | "red" }) {
  const styles = {
    teal: "border-hazard-hair/15 bg-elev text-dim",
    slate: "border-hair bg-elev text-dim",
    amber: "border-hazard-hair/15 bg-elev text-dim",
    red: "border-hazard/15 bg-elev text-hazard"
  };

  return (
    <div className={`rounded-none border p-6  transition-all  ${styles[tone]}`}>
      <p className="text-[10px] uppercase font-bold tracking-[0.2em] opacity-60 mb-2">{title}</p>
      <p className="text-2xl font-black tracking-tight text-phosphor">{value}</p>
    </div>
  );
}

function InsightFallback({ title }: { title: string }) {
  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center text-ghost">
      <div className="flex flex-col items-center gap-4">
        <Loader2 className="h-10 w-10  text-dim" />
        <p className="font-mono text-xs uppercase tracking-widest">{title} Initializing...</p>
      </div>
    </div>
  );
}

function Globe2({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/1500/svg">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9"></path>
    </svg>
  );
}

function EmptyState({ message }: { message: string }) {
  return <div className="rounded-none border border-dashed border-hair bg-elev px-4 py-12 text-center text-sm text-phosphor italic">{message}</div>;
}
