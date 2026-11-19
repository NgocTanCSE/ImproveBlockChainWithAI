"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, ChangeEvent } from "react";
import { fetchJson } from "@/components/dashboard-utils";
import { fetchAPI, formatEth } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
import { Readout } from "@/components/ui/readout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import GlobalAssistantWidget from "@/components/global-assistant-widget";
import {
  Activity,
  Ban,
  Gauge,
  Loader2,
  Play,
  Radio,
  Square,
  Target,
  Wallet,
} from "lucide-react";

interface StressStatus {
  running: boolean;
  rate: number;
  case_mix?: string;
  injected: number;
  detected: number;
  blocked: number;
  tp?: number;
  fp?: number;
  accuracy: number;
  uptime_s: number;
}

interface StressEvent {
  tx_hash: string;
  from: string;
  to: string;
  value_eth: number;
  case_type: string;
  case_label: string;
  is_threat: boolean;
  risk_score: number;
  risk_level: string;
  detected: boolean;
  is_tp: boolean;
  is_fp: boolean;
  blocked: boolean;
  timestamp: string;
}

interface AccountOut {
  address: string;
  label?: string | null;
  entity_type: string;
  account_status: string;
  risk_score: number;
  balance_eth: number;
  total_transactions: number;
}

interface TraceAccount { address: string; }
interface TraceResponse {
  status: string;
  tx_hash: string;
  sender: string;
  receiver: string;
  amount_eth: number;
  block_number: number;
  gas_used: number;
  chain: string;
  rpc_url: string;
}

interface AnalyzeResponse {
  address: string;
  risk_score: number;
  risk_level: string;
  model?: string;
  cached?: boolean;
  blacklisted?: boolean;
  transaction_count?: number;
  detection_count?: number;
  details?: Record<string, Record<string, unknown>>;
  recent_transactions?: Array<Record<string, unknown>>;
}

const DEFAULT_STATUS: StressStatus = {
  running: false, rate: 0, injected: 0, detected: 0, blocked: 0,
  accuracy: 0, uptime_s: 0,
};
const DEFAULT_ACCOUNTS: AccountOut[] = [];
const DEFAULT_EVENTS: StressEvent[] = [];

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetchAPI(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const detail = payload?.detail || payload?.message || `HTTP ${res.status}`;
    throw new Error(typeof detail === "string" ? detail : "Request failed");
  }
  return (payload && typeof payload === "object" && "data" in payload)
    ? (payload as { data: T }).data
    : (payload as T);
}

function shortAddr(addr: string): string {
  return addr && addr.length >= 10
    ? `${addr.slice(0, 6)}...${addr.slice(-4)}`
    : addr || "--";
}

function riskBadgeVariant(level: string): "critical" | "high" | "medium" | "low" | "outline" {
  const lv = String(level || "").toUpperCase();
  const map: Record<string, "critical" | "high" | "medium" | "low" | "outline"> = {
    CRITICAL: "critical",
    HIGH: "high",
    MEDIUM: "medium",
    LOW: "low",
  };
  return map[lv] || "outline";
}

function uptime(seconds: number): string {
  const m = String(Math.floor(seconds / 60)).padStart(2, "0");
  const s = String(Math.floor(seconds % 60)).padStart(2, "0");
  return `${m}:${s}`;
}

export default function StressPage() {
  const [status, setStatus] = useState<StressStatus>(DEFAULT_STATUS);
  const [accounts, setAccounts] = useState<AccountOut[]>(DEFAULT_ACCOUNTS);
  const [events, setEvents] = useState<StressEvent[]>(DEFAULT_EVENTS);
  const [isSaving, setIsSaving] = useState(false);
  const [stressError, setStressError] = useState<string | null>(null);

  const [sendForm, setSendForm] = useState({ sender: "", receiver: "", amount: 0.01 });
  const [traceAccounts, setTraceAccounts] = useState<TraceAccount[]>([]);
  const [sendResult, setSendResult] = useState<TraceResponse | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const [scanAddr, setScanAddr] = useState("");
  const [scanResult, setScanResult] = useState<AnalyzeResponse | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const loadStress = useCallback(async () => {
    const [s, acc, ev] = await Promise.allSettled([
      fetchJson<StressStatus>("/api/admin/stress/status", DEFAULT_STATUS),
      fetchJson<AccountOut[]>("/api/accounts?limit=20", DEFAULT_ACCOUNTS),
      fetchJson<{ events: StressEvent[] }>("/api/admin/stress/events?limit=50", { events: [] }),
    ]);
    if (s.status === "fulfilled") setStatus(s.value);
    if (acc.status === "fulfilled") setAccounts(acc.value);
    if (ev.status === "fulfilled") setEvents(ev.value.events);
  }, []);

  useEffect(() => {
    void loadStress();
    pollRef.current = setInterval(loadStress, 5000);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [loadStress]);

  const loadTraceAccounts = useCallback(async () => {
    const accs = await fetchJson<TraceAccount[]>("/api/trace/accounts", []);
    setTraceAccounts(accs);
    setSendForm((prev) =>
      accs.length >= 2 && !prev.sender && !prev.receiver
        ? { sender: accs[0].address, receiver: accs[1].address, amount: 0.01 }
        : prev,
    );
  }, []);

  useEffect(() => {
    void loadTraceAccounts();
  }, [loadTraceAccounts]);

  const runStress = async (action: "start" | "stop") => {
    setIsSaving(true); setStressError(null);
    try {
      const body = action === "start"
        ? { action: "start", rate: 5, case_mix: "mixed", duration: 0, seed: "sentinel-stress" }
        : { action: "stop" };
      await postJson<{ ok: boolean }>("/api/admin/stress", body);
      await loadStress();
      if (action === "stop") {
        if (pollRef.current) clearInterval(pollRef.current);
        pollRef.current = null;
      } else if (!pollRef.current) {
        pollRef.current = setInterval(loadStress, 5000);
      }
    } catch (e) {
      setStressError(e instanceof Error ? e.message : "stress command failed");
    } finally {
      setIsSaving(false);
    }
  };

  const doInject = async (e: FormEvent) => {
    e.preventDefault(); setSending(true); setSendError(null); setSendResult(null);
    try {
      const res = await postJson<TraceResponse>("/api/trace", sendForm);
      setSendResult(res);
    } catch (e) {
      setSendError(e instanceof Error ? e.message : "inject failed");
    } finally {
      setSending(false);
    }
  };

  const doScan = async (e: FormEvent) => {
    e.preventDefault(); setScanning(true); setScanError(null); setScanResult(null);
    try {
      const addr = scanAddr.toLowerCase().trim();
      if (!/^0x[a-f0-9]{40}$/.test(addr)) throw new Error("Invalid wallet address");
      const res = await fetchJson<AnalyzeResponse>(`/api/analyze/${addr}`);
      setScanResult(res);
    } catch (e) {
      setScanError(e instanceof Error ? e.message : "scan failed");
    } finally {
      setScanning(false);
    }
  };

  const onSendChange = (field: "sender" | "receiver" | "amount") => (e: ChangeEvent<HTMLInputElement>) => {
    setSendForm((prev) => ({ ...prev, [field]: field === "amount" ? Number(e.target.value) : e.target.value }));
  };

  return (
    <>
      <main className="mx-auto flex min-h-screen max-w-6xl flex-col gap-[var(--zone-gap)] bg-canvas p-3 text-phosphor md:p-4">
        <Zone label="STRESS CONSOLE" meta={<Badge variant={status.running ? "live" : "outline"}>{status.running ? "Running" : "Idle"}</Badge>}>
          <ZoneBody className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-phosphor">Traffic Injection Control</h1>
              <p className="mt-1 font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">
                Synthetic adversarial load // detector accuracy telemetry
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={isSaving || status.running}
                onClick={() => void runStress("start")}
              >
                {isSaving && !status.running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                Start
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={!status.running}
                onClick={() => void runStress("stop")}
              >
                <Square className="h-3.5 w-3.5" />
                Stop
              </Button>
            </div>
          </ZoneBody>
        </Zone>

        {stressError && (
          <div className="border-l-2 border-hazard bg-hazard-glass px-3 py-2 font-mono text-[0.62rem] uppercase tracking-[0.06em] text-hazard">
            {stressError}
          </div>
        )}

        <ZoneGrid cols={6} className="grid-cols-3 lg:grid-cols-6">
          <ZoneCell className="p-2.5">
            <span className="flex items-center gap-1.5 font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
              <Radio className="h-3 w-3" /> Injected
            </span>
            <Readout value={status.injected} className="mt-1.5" />
          </ZoneCell>
          <ZoneCell className="p-2.5">
            <span className="flex items-center gap-1.5 font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
              <Target className="h-3 w-3" /> Detected
            </span>
            <Readout value={status.detected} className="mt-1.5" />
          </ZoneCell>
          <ZoneCell className="p-2.5">
            <span className="flex items-center gap-1.5 font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
              <Ban className="h-3 w-3" /> Blocked
            </span>
            <Readout value={status.blocked} tone="hazard" className="mt-1.5" />
          </ZoneCell>
          <ZoneCell className="p-2.5">
            <span className="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
              True +
            </span>
            <Readout value={status.tp ?? 0} tone="dim" className="mt-1.5" />
          </ZoneCell>
          <ZoneCell className="p-2.5">
            <span className="flex items-center gap-1.5 font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
              <Gauge className="h-3 w-3" /> Accuracy
            </span>
            <Readout value={(status.accuracy ?? 0).toFixed(1)} unit="%" className="mt-1.5" />
          </ZoneCell>
          <ZoneCell className="p-2.5">
            <span className="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
              Uptime
            </span>
            <Readout
              value={status.running ? uptime(status.uptime_s) : "--"}
              tone="dim"
              className="mt-1.5"
            />
          </ZoneCell>
        </ZoneGrid>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5 border border-frame bg-panel px-3 py-2 font-mono text-[0.58rem] uppercase tracking-[0.08em] text-ghost">
          <span>
            <Wallet className="mr-1 inline h-3 w-3" />
            {accounts.length} tracked wallets
          </span>
          <span>
            <Activity className="mr-1 inline h-3 w-3" />
            {status.running ? `${status.rate} TPS` : "0 TPS"}
          </span>
          <span>Mix: {status.case_mix || "mixed"}</span>
          <span>Poll: 5s</span>
        </div>

        <Zone label="SEED ACCOUNTS" meta={<Badge variant="outline">{accounts.length}</Badge>}>
          <ZoneBody className="max-h-64 overflow-auto p-0">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Address</th>
                  <th>Type</th>
                  <th className="txt-right">Risk</th>
                  <th className="txt-right">Balance</th>
                  <th className="txt-right">Txs</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((a) => (
                  <tr key={a.address}>
                    <td>{shortAddr(a.address)}</td>
                    <td>{a.entity_type}</td>
                    <td
                      className={cn(
                        "txt-right",
                        a.risk_score > 50 ? "text-hazard" : "text-dim",
                      )}
                    >
                      {a.risk_score.toFixed(1)}
                    </td>
                    <td className="txt-right">{formatEth(a.balance_eth)}</td>
                    <td className="txt-right">{a.total_transactions}</td>
                  </tr>
                ))}
                {accounts.length === 0 && (
                  <tr>
                    <td colSpan={5} className="empty">No seed accounts loaded</td>
                  </tr>
                )}
              </tbody>
            </table>
          </ZoneBody>
        </Zone>

        <Zone label="INJECTED EVENTS" meta={<Badge variant="outline">{events.length}</Badge>}>
          <ZoneBody className="max-h-64 overflow-auto p-0">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Tx</th>
                  <th>Case</th>
                  <th className="txt-right">Risk</th>
                  <th>Hit</th>
                  <th>Blocked</th>
                </tr>
              </thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.tx_hash}>
                    <td>{shortAddr(e.tx_hash)}</td>
                    <td>{e.case_label}</td>
                    <td className={cn("txt-right", e.risk_score > 50 ? "text-hazard" : "text-dim")}>
                      {e.risk_score.toFixed(1)}
                    </td>
                    <td className={e.detected ? "text-phosphor" : "text-ghost"}>
                      {e.detected ? "yes" : "no"}
                    </td>
                    <td className={e.blocked ? "text-hazard" : "text-ghost"}>
                      {e.blocked ? "yes" : "--"}
                    </td>
                  </tr>
                ))}
                {events.length === 0 && (
                  <tr>
                    <td colSpan={5} className="empty">No injected events</td>
                  </tr>
                )}
              </tbody>
            </table>
          </ZoneBody>
        </Zone>

        <div className="grid grid-cols-1 gap-[var(--zone-gap)] lg:grid-cols-2">
          <Zone label="INJECT ON-CHAIN TX">
            <ZoneBody className="flex flex-col gap-3">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void loadTraceAccounts()}
                className="self-start"
              >
                Load Anvil accounts ({traceAccounts.length})
              </Button>
              <form onSubmit={doInject} className="flex flex-col gap-2">
                <div>
                  <label className="mb-1 block font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
                    From
                  </label>
                  <Input
                    value={sendForm.sender}
                    onChange={onSendChange("sender")}
                    placeholder="auto = 1st funded"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
                    To
                  </label>
                  <Input
                    value={sendForm.receiver}
                    onChange={onSendChange("receiver")}
                    placeholder="auto = 2nd funded"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
                    Amount (ETH)
                  </label>
                  <Input
                    type="number"
                    step="0.0001"
                    min={0.0001}
                    value={sendForm.amount}
                    onChange={onSendChange("amount")}
                  />
                </div>
                <Button type="submit" size="sm" disabled={sending} className="self-start">
                  {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  {sending ? "Injecting..." : "Inject on-chain TX"}
                </Button>
              </form>
              {sendError && <p className="font-mono text-[0.62rem] text-hazard">{sendError}</p>}
              {sendResult && (
                <div className="space-y-1.5 border-t border-hair pt-2 font-mono text-[0.6rem] text-dim">
                  <p>
                    <span className="text-ghost">tx_hash:</span> {shortAddr(sendResult.tx_hash)}
                  </p>
                  <p>
                    <span className="text-ghost">block:</span> #{sendResult.block_number}
                    <span className="text-ghost"> · gas:</span> {sendResult.gas_used}
                    <span className="text-ghost"> · chain:</span> {sendResult.chain}
                  </p>
                  <p>
                    <span className="text-ghost">from:</span> {shortAddr(sendResult.sender)}
                    <span className="text-ghost"> → to:</span> {shortAddr(sendResult.receiver)}
                    <span className="text-hazard"> {formatEth(sendResult.amount_eth)} ETH</span>
                  </p>
                  <pre className="max-h-48 overflow-auto border border-frame bg-deck p-2 text-[0.58rem] text-dim">
                    {JSON.stringify(sendResult, null, 2)}
                  </pre>
                </div>
              )}
            </ZoneBody>
          </Zone>

          <Zone label="WALLET RISK SCAN">
            <ZoneBody className="flex flex-col gap-3">
              <form onSubmit={doScan} className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <label className="mb-1 block font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
                    Address
                  </label>
                  <Input
                    value={scanAddr}
                    onChange={(e) => setScanAddr(e.target.value)}
                    placeholder="0x ... 42 chars"
                    required
                  />
                </div>
                <Button type="submit" size="sm" disabled={scanning}>
                  {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  {scanning ? "Scanning..." : "Scan"}
                </Button>
              </form>
              {scanError && <p className="font-mono text-[0.62rem] text-hazard">{scanError}</p>}
              {scanResult && (
                <div className="space-y-2 border-t border-hair pt-2">
                  <p className="break-all font-mono text-[0.6rem] text-dim">{scanResult.address}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={riskBadgeVariant(scanResult.risk_level)}>
                      {scanResult.risk_level}
                    </Badge>
                    <Readout
                      value={scanResult.risk_score?.toFixed(1) ?? "0.0"}
                      unit="%"
                      tone={scanResult.risk_score > 50 ? "hazard" : "default"}
                    />
                    {scanResult.blacklisted && <Badge variant="critical">Blacklisted</Badge>}
                    {scanResult.cached && <Badge variant="outline">Cached</Badge>}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[0.58rem] uppercase tracking-[0.06em] text-ghost">
                    <span>Model: {scanResult.model || "—"}</span>
                    <span>Txs: {scanResult.transaction_count ?? "—"}</span>
                    <span>Detections: {scanResult.detection_count ?? "—"}</span>
                  </div>
                  {scanResult.details && (
                    <pre className="max-h-48 overflow-auto border border-frame bg-deck p-2 text-[0.58rem] text-dim">
                      {JSON.stringify(scanResult.details, null, 2).slice(0, 800)}
                    </pre>
                  )}
                </div>
              )}
            </ZoneBody>
          </Zone>
        </div>
      </main>
      <GlobalAssistantWidget />
    </>
  );
}