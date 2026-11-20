"use client";

export const dynamic = "force-dynamic";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ChevronRight,
  Database,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from "lucide-react";

import {
  fetchAPI,
  fetchWalletNetwork,
  fetchWalletRisk,
  fetchWalletRiskHistory,
  fetchWalletStats,
  fetchWalletTransactionHistory,
  scanWallet,
  updateWalletStatus,
  type WalletScanResult,
} from "@/lib/api";
import { useToast } from "@/lib/toast-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { WalletIdentity } from "@/components/wallet/wallet-identity";
import { WalletFlowGraph } from "@/components/wallet/wallet-flow-graph";
import { WalletNetworkFindings } from "@/components/wallet/wallet-network-findings";
import { WalletCounterpartyMix } from "@/components/wallet/wallet-counterparty-mix";
import { WalletDeepScan } from "@/components/wallet/wallet-deep-scan";
import { WalletVerdict } from "@/components/wallet/wallet-verdict";
import { WalletTransactions } from "@/components/wallet/wallet-transactions";
import { WalletPanel } from "@/components/wallet/wallet-panel";
import { formatEth } from "@/components/wallet/wallet-analytics";

const ADDRESS_RE = /^0x[a-f0-9]{40}$/;

function InsightFallback({ title }: { title: string }) {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-canvas text-dim">
      <div className="flex flex-col items-center gap-3">
        <Loader2 className="h-5 w-5 animate-spin" />
        <p className="text-[13px]">{title} is loading</p>
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  unit,
  tone = "default",
}: {
  label: string;
  value: string;
  unit?: string;
  tone?: "default" | "hazard" | "dim";
}) {
  return (
    <div className="wallet-kpi">
      <span className="wallet-kpi-label">{label}</span>
      <span
        className={`wallet-kpi-value ${
          tone === "hazard" ? "text-hazard" : tone === "dim" ? "text-dim" : "text-phosphor"
        }`}
      >
        {value}
        {unit ? <span className="ml-1.5 font-sans text-[11px] font-normal text-ghost">{unit}</span> : null}
      </span>
    </div>
  );
}

export default function WalletInsightPage() {
  return (
    <Suspense fallback={<InsightFallback title="Wallet intelligence" />}>
      <WalletInsightContent />
    </Suspense>
  );
}

function WalletInsightContent() {
  const params = useParams<{ address: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { notify } = useToast();

  const rawAddress = decodeURIComponent(params?.address || "");
  const address = rawAddress.toLowerCase().trim();
  const valid = ADDRESS_RE.test(address);
  const chain = searchParams.get("chain") || "ethereum";
  const feature = searchParams.get("feature") || "0";
  const contextQuery = `?${new URLSearchParams({ feature, chain }).toString()}`;

  const [depth, setDepth] = useState(2);
  const [minValueEth, setMinValueEth] = useState(0);
  const [highlight, setHighlight] = useState<Set<string> | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<"monitor" | "escalate" | "block" | null>(null);
  const [chainData, setChainData] = useState<Record<string, unknown> | null>(null);
  const [chainLoading, setChainLoading] = useState(false);
  const [chainError, setChainError] = useState<string | null>(null);

  const autoScanRef = useRef<string>("");
  const scanLockRef = useRef(false);

  // The workbench is a reading surface: drop the global CRT scanline/noise
  // overlay while this page is mounted so data stays crisp, then restore it.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("no-grain");
    return () => root.classList.remove("no-grain");
  }, []);

  const riskQuery = useQuery({
    queryKey: ["walletRisk", address],
    queryFn: () => fetchWalletRisk(address),
    enabled: valid,
    retry: 1,
    staleTime: 30_000,
  });

  const statsQuery = useQuery({
    queryKey: ["walletInsightStats", address, chain],
    queryFn: () => fetchWalletStats(address),
    enabled: valid,
    retry: 1,
  });

  const txsQuery = useQuery({
    queryKey: ["walletInsightTx", address, chain],
    queryFn: () => fetchWalletTransactionHistory(address, 100),
    enabled: valid,
    retry: 1,
  });

  const networkQuery = useQuery({
    queryKey: ["walletNetwork", address, chain, depth, minValueEth],
    queryFn: () => fetchWalletNetwork(address, { depth, minValueEth, limitNodes: 60, chain }),
    enabled: valid,
    retry: 1,
    staleTime: 60_000,
  });

  const historyQuery = useQuery({
    queryKey: ["walletRiskHistory", address],
    queryFn: () => fetchWalletRiskHistory(address, 20),
    enabled: valid && riskQuery.data?.status === "ok",
    retry: 1,
  });

  const result = (riskQuery.data as WalletScanResult | undefined) ?? null;

  const runScan = useCallback(
    async (force: boolean) => {
      if (!valid || scanLockRef.current) return;
      scanLockRef.current = true;
      setScanning(true);
      setScanError(null);
      try {
        const data = await scanWallet(address, { force });
        queryClient.setQueryData(["walletRisk", address], data);
        notify(
          force
            ? `Scan complete — ${Number(data.headline_score).toFixed(1)}% ${data.headline_level}`
            : `Initial scan complete — ${Number(data.headline_score).toFixed(1)}% ${data.headline_level}`,
          data.headline_level === "HIGH" || data.headline_level === "CRITICAL" ? "warning" : "success",
        );
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["walletNetwork", address] }),
          queryClient.invalidateQueries({ queryKey: ["walletRiskHistory", address] }),
          queryClient.invalidateQueries({ queryKey: ["walletInsightStats", address] }),
          queryClient.invalidateQueries({ queryKey: ["walletInsightTx", address] }),
        ]);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Scan failed";
        setScanError(message);
        notify(message, "error");
      } finally {
        scanLockRef.current = false;
        setScanning(false);
      }
    },
    [address, notify, queryClient, valid],
  );

  // Policy: auto-scan once when the wallet has never been assessed. No scan
  // on tab changes, and a failure requires an explicit retry.
  useEffect(() => {
    if (!valid || !riskQuery.data) return;
    if (riskQuery.data.status !== "never_scanned") return;
    if (autoScanRef.current === address) return;
    autoScanRef.current = address;
    void runScan(false);
  }, [address, riskQuery.data, runScan, valid]);

  async function loadChainData() {
    if (chainLoading) return;
    setChainLoading(true);
    setChainError(null);
    try {
      const base = process.env.NEXT_PUBLIC_API_URL || "/api";
      const endpoints: Array<[string, string]> = [
        ["balance", `${base}/wallet/${address}/balance`],
        ["stats", `${base}/wallets/${address}/stats`],
        ["risk", `${base}/wallets/${address}/risk`],
        ["network", `${base}/wallets/${address}/network?depth=2&limit_nodes=20`],
        ["transactions", `${base}/wallet/${address}/transactions?limit=5`],
      ];
      const entries = await Promise.all(
        endpoints.map(async ([key, url]) => {
          const response = await fetchAPI(url, { timeout: 15000, retry: 0 });
          if (!response.ok) {
            return [key, { error: `HTTP ${response.status}` }] as const;
          }
          return [key, await response.json()] as const;
        }),
      );
      setChainData(Object.fromEntries(entries));
    } catch (error) {
      setChainError(error instanceof Error ? error.message : "Failed to load chain payload");
    } finally {
      setChainLoading(false);
    }
  }

  function exportJson() {
    const payload = {
      exported_at: new Date().toISOString(),
      address,
      chain,
      risk: riskQuery.data ?? null,
      stats: statsQuery.data ?? null,
      network: networkQuery.data ?? null,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `wallet-${address || "unknown"}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    notify("Wallet payload exported", "success");
  }

  function openInvalidAddress(value: string) {
    notify(`Invalid address format: ${value}`, "error");
  }

  async function handleAction(kind: "monitor" | "escalate" | "block") {
    if (!result) return;
    if (kind === "monitor") {
      notify("Wallet noted for monitoring — no status change applied", "info");
      return;
    }
    setActionBusy(kind);
    try {
      const status = kind === "block" ? "frozen" : "under_review";
      const reason = `AI verdict: ${result.headline_level} (headline ${Number(
        result.headline_score || 0,
      ).toFixed(1)}%)`;
      await updateWalletStatus(address, status, reason);
      notify(
        kind === "block"
          ? "Wallet frozen — AuditLog entry written"
          : "Wallet escalated to under_review — AuditLog entry written",
        kind === "block" ? "warning" : "success",
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["walletInsightStats", address] }),
        queryClient.invalidateQueries({ queryKey: ["walletRisk", address] }),
      ]);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Status change failed", "error");
    } finally {
      setActionBusy(null);
    }
  }

  const stats = statsQuery.data ?? null;
  const netFlow = Number(stats?.net_flow_eth ?? stats?.eth_balance ?? 0);
  const totalIn = Number(stats?.eth_received ?? 0);
  const totalOut = Number(stats?.eth_sent ?? 0);
  const transactionCount = Number(stats?.total_transactions ?? txsQuery.data?.length ?? 0);
  const detectionCount = Number(result?.detection_count ?? 0);

  const riskError = scanError || (riskQuery.error instanceof Error ? riskQuery.error.message : null);
  const networkError = networkQuery.error instanceof Error ? networkQuery.error.message : null;
  const txError = txsQuery.error instanceof Error ? txsQuery.error.message : null;

  const network = networkQuery.data ?? null;
  const highlightCount = highlight?.size ?? 0;

  const tabs = useMemo(
    () => [
      { value: "transactions", label: "Transactions", count: txsQuery.data?.length },
      { value: "graph", label: "Flow graph", count: network?.stats.nodes },
      { value: "ai", label: "AI deep scan" },
      { value: "rpc", label: "Raw data" },
    ],
    [network, txsQuery.data],
  );

  if (!valid) {
    return (
      <div className="wallet-page min-h-[100dvh] bg-canvas px-4 py-6 text-phosphor md:px-6">
        <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-4">
          <div className="flex items-center gap-2 text-[12.5px] text-dim">
            <Link href={`/reporting/dashboard${contextQuery}`} className="transition-colors hover:text-phosphor">
              Sentinel
            </Link>
            <ChevronRight className="h-3.5 w-3.5 text-ghost" />
            <span className="text-phosphor">Wallet intelligence</span>
          </div>
          <WalletPanel title="Invalid address">
            <div className="flex flex-col items-center gap-4 py-16 text-center">
              <p className="max-w-lg break-all font-mono text-[15px] text-hazard">{rawAddress || "(empty)"}</p>
              <p className="max-w-md text-[13px] leading-relaxed text-dim">
                Expected a 42-character hex address (0x + 40 hex digits). Navigation and graph links are disabled for
                malformed addresses.
              </p>
              <Button variant="outline" size="sm" onClick={() => router.push(`/reporting/dashboard${contextQuery}`)}>
                Back to dashboard
              </Button>
            </div>
          </WalletPanel>
        </div>
      </div>
    );
  }

  return (
    <div className="wallet-page min-h-[100dvh] bg-canvas px-4 py-5 text-phosphor md:px-6 md:py-6">
      <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-[var(--wallet-gap)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav className="flex items-center gap-2 text-[12.5px] text-dim" aria-label="Breadcrumb">
            <Link
              href={`/reporting/dashboard${contextQuery}`}
              className="inline-flex items-center gap-1.5 transition-colors hover:text-phosphor"
            >
              <ShieldCheck className="h-3.5 w-3.5" /> Sentinel
            </Link>
            <ChevronRight className="h-3.5 w-3.5 text-ghost" />
            <span className="text-phosphor">Wallet intelligence</span>
          </nav>
          <Link
            href={`/reporting/dashboard${contextQuery}`}
            className="inline-flex items-center gap-1.5 text-[12.5px] text-dim transition-colors hover:text-phosphor"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to dashboard
          </Link>
        </div>

        <WalletIdentity
          address={address}
          chain={chain}
          result={result}
          stats={stats}
          loading={riskQuery.isLoading}
          scanning={scanning}
          error={riskError}
          onRescan={() => void runScan(true)}
          onExport={exportJson}
        />

        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <KpiCard
            label="Net flow"
            value={statsQuery.isLoading ? "—" : formatEth(netFlow, 2)}
            unit="ETH"
            tone="dim"
          />
          <KpiCard label="Total in" value={statsQuery.isLoading ? "—" : formatEth(totalIn, 2)} unit="ETH" />
          <KpiCard label="Total out" value={statsQuery.isLoading ? "—" : formatEth(totalOut, 2)} unit="ETH" />
          <KpiCard
            label="Transactions"
            value={statsQuery.isLoading ? "—" : String(transactionCount)}
            tone="dim"
          />
          <KpiCard
            label="Detections"
            value={riskQuery.isLoading ? "—" : String(detectionCount)}
            tone={detectionCount > 0 ? "hazard" : "dim"}
          />
        </div>

        <Tabs
          defaultValue="transactions"
          className="w-full"
          onValueChange={(value) => {
            if (value === "rpc" && !chainData && !chainLoading) void loadChainData();
          }}
        >
          <TabsList className="h-auto w-full flex-wrap justify-start gap-1 border border-frame bg-panel p-1">
            {tabs.map((tab) => (
              <TabsTrigger
                key={tab.value}
                value={tab.value}
                className="h-9 flex-none gap-2 border-0 px-4 font-sans text-[12.5px] font-semibold normal-case tracking-normal text-dim transition-colors data-[state=active]:border-0 data-[state=active]:bg-elev data-[state=active]:text-phosphor hover:text-phosphor"
              >
                {tab.label}
                {typeof tab.count === "number" ? (
                  <span className="font-mono text-[11px] font-normal text-ghost">{tab.count}</span>
                ) : null}
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="transactions" className="mt-4">
            <WalletPanel
              title="Transfers"
              meta={
                txsQuery.data
                  ? `${txsQuery.data.length} loaded${txsQuery.data.length >= 100 ? " (latest 100)" : ""}`
                  : "Loading"
              }
            >
              <WalletTransactions
                transactions={txsQuery.data ?? []}
                loading={txsQuery.isLoading}
                error={txError}
                contextQuery={contextQuery}
                onReload={() => void txsQuery.refetch()}
                onInvalidAddress={openInvalidAddress}
              />
            </WalletPanel>
          </TabsContent>

          <TabsContent value="graph" className="mt-4">
            <div className="flex flex-col gap-[var(--wallet-gap)]">
              <WalletPanel
                title="Flow graph"
                meta={
                  network
                    ? `${network.stats.nodes} wallets · ${network.stats.edges} links · ${network.stats.total_edge_value_eth.toFixed(2)} ETH`
                    : undefined
                }
                actions={
                  highlightCount > 0 ? (
                    <span className="text-[12px] text-hazard">{highlightCount} highlighted</span>
                  ) : null
                }
              >
                <WalletFlowGraph
                  network={network}
                  loading={networkQuery.isLoading || networkQuery.isFetching}
                  error={networkError}
                  depth={depth}
                  minValueEth={minValueEth}
                  highlight={highlight}
                  onDepthChange={(value) => {
                    setDepth(value);
                    setHighlight(null);
                  }}
                  onMinValueChange={setMinValueEth}
                  onReload={() => void networkQuery.refetch()}
                  onClearHighlight={() => setHighlight(null)}
                  onNodeClick={(value) => {
                    setHighlight(null);
                    router.push(`/insights/wallet/${value}${contextQuery}`);
                  }}
                  onInvalidAddress={openInvalidAddress}
                />
              </WalletPanel>

              <WalletPanel title="Network findings">
                <WalletNetworkFindings
                  network={network}
                  loading={networkQuery.isLoading}
                  highlight={highlight}
                  onHighlight={setHighlight}
                  onOpen={(value) => router.push(`/insights/wallet/${value}${contextQuery}`)}
                />
              </WalletPanel>

              <WalletPanel title="Counterparty mix">
                <WalletCounterpartyMix
                  network={network}
                  loading={networkQuery.isLoading}
                  error={networkError}
                  onOpen={(value) => router.push(`/insights/wallet/${value}${contextQuery}`)}
                  onInvalidAddress={openInvalidAddress}
                  onReload={() => void networkQuery.refetch()}
                />
              </WalletPanel>
            </div>
          </TabsContent>

          <TabsContent value="ai" className="mt-4">
            <div className="grid grid-cols-1 gap-[var(--wallet-gap)] xl:grid-cols-12">
              <WalletPanel title="AI deep scan" className="xl:col-span-7">
                <WalletDeepScan
                  result={result}
                  history={historyQuery.data ?? []}
                  network={network}
                  loading={riskQuery.isLoading}
                  scanning={scanning}
                  onRescan={() => void runScan(true)}
                />
              </WalletPanel>

              <WalletPanel title="Verdict" className="xl:col-span-5 self-start">
                <WalletVerdict
                  result={result}
                  loading={riskQuery.isLoading}
                  actionBusy={actionBusy}
                  onAction={(kind) => void handleAction(kind)}
                />
              </WalletPanel>
            </div>
          </TabsContent>

          <TabsContent value="rpc" className="mt-4">
            <WalletPanel
              title="Database snapshot"
              actions={
                <Button variant="outline" size="sm" onClick={() => void loadChainData()} disabled={chainLoading}>
                  {chainLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                  Refresh
                </Button>
              }
            >
              {chainLoading ? (
                <div className="flex flex-col items-center justify-center gap-3 py-16">
                  <Loader2 className="h-5 w-5 animate-spin text-dim" />
                  <p className="text-[13px] text-dim">Reading balance, stats, risk and graph payloads…</p>
                </div>
              ) : chainData ? (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center gap-2 text-[12.5px] text-dim">
                    <Database className="h-4 w-4" />
                    <span>Exact rows behind this page, fetched from the backend API.</span>
                  </div>
                  <pre className="max-h-[560px] overflow-auto border border-frame bg-canvas p-4 font-mono text-[12px] leading-relaxed text-dim">
                    {JSON.stringify(chainData, null, 2)}
                  </pre>
                  <div className="flex justify-end">
                    <Button variant="outline" size="sm" onClick={() => void loadChainData()} disabled={chainLoading}>
                      <Terminal className="h-3.5 w-3.5" /> Reload payload
                    </Button>
                  </div>
                </div>
              ) : chainError ? (
                <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
                  <p className="text-[13px] text-hazard">{chainError}</p>
                  <Button variant="outline" size="sm" onClick={() => void loadChainData()}>
                    Retry
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-4 py-16 text-center">
                  <Database className="h-8 w-8 text-ghost" strokeWidth={1.25} />
                  <p className="max-w-sm text-[13px] leading-relaxed text-dim">
                    Inspect the exact rows behind this page: balance, aggregate stats, risk assessment, graph and the
                    latest transactions.
                  </p>
                  <Button variant="outline" size="sm" onClick={() => void loadChainData()}>
                    Load snapshot
                  </Button>
                </div>
              )}
            </WalletPanel>
          </TabsContent>
        </Tabs>

        {riskQuery.isLoading && !result && (
          <div className="flex items-center justify-center gap-2 border border-frame bg-panel py-3">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-dim" />
            <span className="text-[12.5px] text-dim">Fetching assessment…</span>
          </div>
        )}

        {!riskQuery.isLoading && !network && !networkError && (
          <Empty message="Network data will appear once the wallet has transactions in the selected chain." />
        )}
      </div>
    </div>
  );
}