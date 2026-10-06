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
import { authFetch } from "@/lib/auth-fetch";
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
  const role = searchParams.get("role") || "system_admin";
  const feature = searchParams.get("feature") || "0";
  const router = useRouter();
  
  const contextQuery = `?${new URLSearchParams({ role, feature, chain }).toString()}`;
  
  const [alchemyData, setAlchemyData] = useState<any>(null);
  const [alchemyLoading, setAlchemyLoading] = useState(false);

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

  async function fetchAlchemyData() {
    if (alchemyData) return;
    setAlchemyLoading(true);
    try {
      const res = await authFetch(`${process.env.NEXT_PUBLIC_API_URL || "/api"}/diagnostics/chain/${address}`);
      if (!res.ok) throw new Error("Failed to fetch alchemy data");
      setAlchemyData(await res.json());
    } catch (err) {
      console.error(err);
    } finally {
      setAlchemyLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-bg-primary text-text-primary p-6 selection:bg-bg-elevated">
      <div className="max-w-7xl mx-auto space-y-8">
        
        {/* Breadcrumbs & Back */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm text-text-primary">
            <Link href={`/reporting/dashboard${contextQuery}`} className="hover:text-text-secondary transition-colors flex items-center gap-1">
              <ShieldCheck className="h-4 w-4" /> Sentinel Dashboard
            </Link>
            <ChevronRight className="h-4 w-4" />
            <span className="text-text-secondary font-medium">Wallet Intelligence</span>
          </div>
          <Link href={`/reporting/dashboard${contextQuery}`} className="inline-flex items-center gap-2 text-sm font-medium text-text-muted hover:text-text-primary transition-all">
            <ArrowLeft className="h-4 w-4" /> Back to Context
          </Link>
        </div>

        {/* Profile Header */}
        <header className="relative overflow-hidden rounded-none border border-border-weak bg-bg-panel p-8  ">
          <div className="absolute inset-0 bg-bg-elevated from-teal-500/5 /5 pointer-events-none" />
          
          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
            <div className="flex items-center gap-6">
              <div className="flex h-20 w-20 items-center justify-center rounded-none bg-bg-elevated    ">
                <Wallet className="h-10 w-10 text-bg-primary" />
              </div>
              <div>
                <h1 className="text-3xl font-bold tracking-tight text-text-primary font-mono">{address}</h1>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <Badge className="bg-bg-elevated text-text-secondary border-border-weak px-3 py-1 text-[10px] font-bold uppercase tracking-widest">Active Identity</Badge>
                  <div className="flex items-center gap-2 rounded-none border border-border-weak bg-bg-elevated px-3 py-1 text-xs text-text-muted">
                    <Globe className="h-3.5 w-3.5" /> {chain.toUpperCase()} NETWORK
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-8 lg:border-l lg:border-border-weak lg:pl-8">
              <div className="text-center">
                <p className="text-[10px] font-bold text-text-primary uppercase tracking-[0.2em] mb-1">AI Risk Score</p>
                <div className={`text-5xl font-black tracking-tighter ${
                  (aiAnalysis?.risk_score ?? 0) > 80 ? "text-accent-red" : (aiAnalysis?.risk_score ?? 0) > 50 ? "text-text-secondary" : "text-text-secondary"
                }`}>
                  {aiAnalysis?.risk_score?.toFixed(0) ?? stats?.wallet_info?.risk_score?.toFixed(0) ?? "0"}%
                </div>
              </div>
              <div className="hidden sm:block">
                <p className="text-[10px] font-bold text-text-primary uppercase tracking-[0.2em] mb-1">Status</p>
                <Badge variant="outline" className="border-border-weak text-text-secondary px-4 py-1.5 rounded-none font-bold">
                  {stats?.account_status?.toUpperCase() || "UNKNOWN"}
                </Badge>
              </div>
            </div>
          </div>
        </header>

        {/* Top Metrics */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <MetricCard title="Balance" value={statsLoading ? "..." : formatEthValue(stats?.eth_balance ?? 0)} tone="teal" />
          <MetricCard title="Total Volume" value={statsLoading ? "..." : formatEthValue((stats?.eth_sent ?? 0) + (stats?.eth_received ?? 0))} tone="slate" />
          <MetricCard title="Inbound Tx" value={statsLoading ? "..." : String(stats?.total_transactions ?? 0)} tone="slate" />
          <MetricCard title="Detections" value={aiLoading ? "..." : String(aiAnalysis?.detection_count ?? 0)} tone={(aiAnalysis?.risk_score ?? 0) > 50 ? "amber" : "slate"} />
        </div>

        {/* Main Content Tabs */}
        <Tabs defaultValue="transactions" className="w-full">
          <TabsList className="w-full justify-start h-auto p-1 bg-bg-elevated border border-border-weak rounded-none mb-6  overflow-x-auto flex-nowrap no-scrollbar">
            <TabsTrigger value="transactions" className="rounded-none px-6 py-2.5 data-[state=active]:bg-accent-green data-[state=active]:text-text-primary font-bold text-xs uppercase tracking-widest transition-all">
              Transactions
            </TabsTrigger>
            <TabsTrigger value="connections" className="rounded-none px-6 py-2.5 data-[state=active]:bg-accent-green data-[state=active]:text-text-primary font-bold text-xs uppercase tracking-widest transition-all">
              Connection Graph
            </TabsTrigger>
            <TabsTrigger value="ai" className="rounded-none px-6 py-2.5 data-[state=active]:bg-accent-green data-[state=active]:text-text-primary font-bold text-xs uppercase tracking-widest transition-all">
              AI Deep Scan
            </TabsTrigger>
            <TabsTrigger value="alchemy" onClick={() => void fetchAlchemyData()} className="rounded-none px-6 py-2.5 data-[state=active]:bg-accent-green data-[state=active]:text-text-primary font-bold text-xs uppercase tracking-widest transition-all">
              Raw Chain Data
            </TabsTrigger>
          </TabsList>

          <TabsContent value="transactions" className="mt-0   ">
            <Card className="bg-bg-elevated border-border-weak rounded-none overflow-hidden  ">
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-bg-panel text-text-primary border-b border-border-weak">
                      <tr>
                        <th className="px-8 py-5 font-bold uppercase tracking-widest text-[10px]">Movement</th>
                        <th className="px-8 py-5 font-bold uppercase tracking-widest text-[10px]">Counterparty</th>
                        <th className="px-8 py-5 font-bold uppercase tracking-widest text-[10px]">Value</th>
                        <th className="px-8 py-5 font-bold uppercase tracking-widest text-[10px]">Block Time</th>
                      </tr>
                    </thead>
                    <tbody className="border-t-2 border-border-weak bg-bg-elevated">
                      {txLoading ? (
                         <tr><td colSpan={4} className="px-8 py-20 text-center"><Loader2 className="h-8 w-8  mx-auto text-text-secondary" /></td></tr>
                      ) : txs && txs.length > 0 ? (
                        txs.map((tx: any, i: number) => (
                          <tr key={tx.tx_hash} className="group hover:bg-bg-elevated transition-all ">
                            <td className="px-8 py-5">
                              {tx.direction === "out" 
                                ? <div className="flex items-center gap-3 text-text-muted font-bold"><div className="h-8 w-8 rounded-none bg-bg-elevated flex items-center justify-center group-hover:bg-bg-elevated"><ArrowUpRight className="h-4 w-4" /></div> SEND</div>
                                : <div className="flex items-center gap-3 text-text-secondary font-bold"><div className="h-8 w-8 rounded-none bg-bg-elevated flex items-center justify-center group-hover:bg-bg-elevated/15"><ArrowDownLeft className="h-4 w-4" /></div> RECEIVE</div>
                              }
                            </td>
                            <td className="px-8 py-5">
                              <Link href={`/insights/wallet/${tx.counterparty}${contextQuery}`} className="font-mono text-xs text-text-muted hover:text-text-secondary transition-colors">
                                {tx.counterparty}
                              </Link>
                            </td>
                            <td className="px-8 py-5 font-black text-text-primary text-base">
                              {formatEthValue(tx.value_eth)}
                            </td>
                            <td className="px-8 py-5 text-text-primary text-xs font-medium">
                              {new Date(tx.timestamp).toLocaleString()}
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr><td colSpan={4} className="px-8 py-20 text-center text-text-primary italic">No transactions found for this address.</td></tr>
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
                <Card className="bg-bg-elevated border-border-weak rounded-none p-12 min-h-[500px] flex items-center justify-center ">
                   <div className="text-center max-w-sm">
                      <div className="relative mb-8 mx-auto w-24 h-24">
                        <div className="absolute inset-0 bg-accent-green/15 rounded-none " />
                        <div className="relative flex h-24 w-24 items-center justify-center rounded-none bg-bg-elevated border border-border-weak">
                           <Brain className="h-10 w-10 text-text-secondary" />
                        </div>
                      </div>
                      <h3 className="text-xl font-bold text-text-primary mb-2">Analyzing Multi-hop Flows</h3>
                      <p className="text-sm text-text-muted leading-relaxed">AI is mapping the hidden relationships between this address and {connections?.connections?.length || 0} unique counterparties.</p>
                      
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
                <h3 className="text-xs font-bold text-text-primary uppercase tracking-[0.2em] px-2">Counterparty Risk Mix</h3>
                {connLoading ? (
                  <div className="p-10 text-center"><Loader2 className="h-6 w-6  mx-auto text-text-muted" /></div>
                ) : connections?.connections?.map((conn: any, i: number) => (
                   <div key={i} className="p-4 rounded-none bg-bg-elevated border border-border-weak flex items-center justify-between hover:border-border-weak transition-all cursor-pointer">
                      <div className="flex items-center gap-3">
                        <div className="h-8 w-8 rounded-none bg-bg-elevated flex items-center justify-center text-text-muted"><Link2 className="h-3.5 w-3.5" /></div>
                        <div>
                          <p className="text-xs font-mono text-text-secondary">{shortAddress(conn.address)}</p>
                          <p className="text-[10px] text-text-primary uppercase font-bold">{conn.direction} interaction</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-xs font-bold text-text-primary">{conn.tx_count} TX</p>
                        <p className="text-[10px] text-text-secondary font-black">{formatEthValue(conn.total_value_eth)}</p>
                      </div>
                   </div>
                ))}
              </div>
            </div>
          </TabsContent>

          <TabsContent value="ai" className="mt-0   ">
             <div className="grid gap-6 lg:grid-cols-2">
                <Card className="bg-bg-elevated border-border-weak rounded-none p-8 ">
                   <div className="flex items-center gap-4 mb-8 text-text-secondary">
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
                            <PolarGrid stroke="#525262" />
                            <PolarAngleAxis dataKey="subject" tick={{ fill: '#525262', fontSize: 10 }} />
                            <PolarRadiusAxis angle={30} domain={[0, 100]} tick={false} axisLine={false} />
                            <Radar name="Risk Level" dataKey="A" stroke="#A9A9B3" fill="#A9A9B3" fillOpacity={0.5} />
                         </RadarChart>
                      </ResponsiveContainer>
                   </div>

                   <div className="mt-8 grid grid-cols-2 gap-4">
                      <div className="p-4 rounded-none bg-bg-elevated border border-border-weak">
                         <p className="text-[10px] font-bold text-text-primary uppercase mb-1">Risk Confidence</p>
                         <p className="text-2xl font-black text-text-primary">{aiAnalysis?.risk_score?.toFixed(1) || 0}%</p>
                      </div>
                      <div className="p-4 rounded-none bg-bg-elevated border border-border-weak">
                         <p className="text-[10px] font-bold text-text-primary uppercase mb-1">Detections</p>
                         <p className="text-2xl font-black text-text-primary">{aiAnalysis?.detection_count || 0}</p>
                      </div>
                   </div>
                </Card>

                <Card className="bg-bg-elevated border-border-weak rounded-none p-8 ">
                   <div className="flex items-center gap-4 mb-8 text-text-secondary">
                      <Brain className="h-8 w-8" />
                      <h3 className="text-xl font-black uppercase tracking-tighter">Neural Verdict</h3>
                   </div>
                   <div className="space-y-6">
                      <div className="p-6 rounded-none bg-bg-panel border border-border-weak">
                         <p className="text-xs font-bold text-text-primary uppercase tracking-widest mb-2">AI Summary</p>
                         <p className="text-sm text-text-secondary leading-relaxed italic">
                            &quot;{aiAnalysis?.ai_insight || "Analyzing behavioral signatures against multi-chain clusters. Waiting for scan completion..."}&quot;
                         </p>
                      </div>
                      <div className="space-y-3">
                         <h4 className="text-[10px] font-bold text-text-primary uppercase tracking-widest">Heuristic Indicators</h4>
                         {(aiAnalysis?.details?.money_laundering?.reasons || []).concat(aiAnalysis?.details?.scam?.reasons || []).length > 0 ? (
                           (aiAnalysis?.details?.money_laundering?.reasons || []).concat(aiAnalysis?.details?.scam?.reasons || []).slice(0, 4).map((reason: string, idx: number) => (
                             <div key={idx} className="flex items-center gap-3 p-3 rounded-none bg-bg-elevated border border-border-weak text-xs text-accent-red">
                                <AlertTriangle className="h-3.5 w-3.5" /> {reason}
                             </div>
                           ))
                         ) : (
                           <div className="flex items-center gap-3 p-3 rounded-none bg-bg-elevated border border-border-weak text-xs text-text-secondary">
                              <ShieldCheck className="h-3.5 w-3.5" /> No specific heuristic triggers detected.
                           </div>
                         )}
                      </div>
                   </div>
                </Card>
             </div>
          </TabsContent>

          <TabsContent value="alchemy" className="mt-0   ">
            <Card className="bg-bg-elevated border-border-weak rounded-none p-8 ">
              {alchemyLoading ? (
                <div className="flex flex-col items-center justify-center py-20 gap-4">
                   <Loader2 className="h-10 w-10  text-text-secondary" />
                   <p className="text-sm font-mono text-text-primary uppercase tracking-widest">Querying Global Chain Indexer...</p>
                </div>
              ) : alchemyData ? (
                <div className="space-y-6">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                       <Database className="h-5 w-5 text-text-secondary" />
                       <h3 className="text-lg font-bold text-text-primary">Live Blockchain Node RPC (Anvil / EVM)</h3>
                    </div>
                    <Badge variant="outline" className="border-border-weak text-text-secondary bg-bg-elevated">LIVE NODE ACCESS</Badge>
                  </div>
                  <div className="relative">
                    <div className="absolute top-4 right-4 text-[10px] font-mono text-text-secondary/20">RAW_JSON_BLOCK</div>
                    <pre className="bg-bg-panel p-8 rounded-none border border-border-weak overflow-auto max-h-[600px] text-xs font-mono text-text-secondary/40 leading-relaxed scrollbar-thin scrollbar-thumb-bg-elevated">
                      {JSON.stringify(alchemyData, null, 2)}
                    </pre>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-20 gap-6 border-2 border-dashed border-border-weak rounded-none">
                   <Database className="h-12 w-12 text-text-muted" />
                   <p className="text-text-primary text-center max-w-sm italic">Click the button below to query live on-chain balance, nonce, and telemetry directly from the Anvil node RPC.</p>
                   <Button onClick={() => void fetchAlchemyData()} className="bg-bg-elevated border border-border-weak text-text-secondary hover:bg-bg-elevated">Query Live Node RPC</Button>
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
    teal: "border-accent-green/15 bg-bg-elevated text-text-secondary",
    slate: "border-border-weak bg-bg-elevated text-text-secondary",
    amber: "border-accent-red/15 bg-bg-elevated text-text-secondary",
    red: "border-red-500/15 bg-bg-elevated text-accent-red"
  };
  
  return (
    <div className={`rounded-none border p-6  transition-all  ${styles[tone]}`}>
      <p className="text-[10px] uppercase font-bold tracking-[0.2em] opacity-60 mb-2">{title}</p>
      <p className="text-2xl font-black tracking-tight text-text-primary">{value}</p>
    </div>
  );
}

function InsightFallback({ title }: { title: string }) {
  return (
    <div className="min-h-screen bg-bg-primary flex items-center justify-center text-text-muted">
      <div className="flex flex-col items-center gap-4">
        <Loader2 className="h-10 w-10  text-text-secondary" />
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
  return <div className="rounded-none border border-dashed border-border-weak bg-bg-elevated px-4 py-12 text-center text-sm text-text-primary italic">{message}</div>;
}
