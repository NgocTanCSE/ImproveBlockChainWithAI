"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, ChangeEvent } from "react";
import { fetchJson } from "@/components/dashboard-utils";
import { fetchAPI, formatEth } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Zone, ZoneBody } from "@/components/ui/zone";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import GlobalAssistantWidget from "@/components/global-assistant-widget";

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

const BUTTON_BASE =
  "inline-flex items-center justify-center rounded-none border border-hair bg-deck text-phosphor text-xs font-bold px-3 py-1.5 disabled:opacity-50 hover:text-dim transition-colors";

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
    ? `${addr.slice(0, 6)}…${addr.slice(-4)}`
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

function Stat({ value, label, hazard = false }: { value: React.ReactNode; label: string; hazard?: boolean }) {
  return (
    <div className="rounded-none bg-elev border border-hair px-2 py-2 flex flex-col items-center gap-1">
      <span className={cn("text-lg font-bold", hazard ? "text-hazard" : "text-phosphor")}>{value}</span>
      <span className="text-[10px] uppercase tracking-wider text-ghost">{label}</span>
    </div>
  );
}

function Uptime({ seconds }: { seconds: number }) {
  const m = String(Math.floor(seconds / 60)).padStart(2, "0");
  const s = String(Math.floor(seconds % 60)).padStart(2, "0");
  return <>{m}:{s}</>;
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

  const loadStress = async () => {
    const [s, acc, ev] = await Promise.allSettled([
      fetchJson<StressStatus>("/api/admin/stress/status", DEFAULT_STATUS),
      fetchJson<AccountOut[]>("/api/accounts?limit=20", DEFAULT_ACCOUNTS),
      fetchJson<{ events: StressEvent[] }>("/api/admin/stress/events?limit=50", { events: [] }),
    ]);
    if (s.status === "fulfilled") setStatus(s.value);
    if (acc.status === "fulfilled") setAccounts(acc.value);
    if (ev.status === "fulfilled") setEvents(ev.value.events);
  };

  useEffect(() => {
    loadStress();
    pollRef.current = setInterval(loadStress, 5000);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, []);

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

  const loadTraceAccounts = useCallback(async () => {
    const accs = await fetchJson<TraceAccount[]>("/api/trace/accounts", []);
    setTraceAccounts(accs);
    if (accs.length >= 2) {
      setSendForm((prev) =>
        prev.sender || prev.receiver
          ? prev
          : { sender: accs[0].address, receiver: accs[1].address, amount: 0.01 }
      );
    }
  }, []);

  useEffect(() => {
    loadTraceAccounts();
  }, [loadTraceAccounts]);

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
      <main className="min-h-screen bg-canvas text-phosphor p-6 max-w-6xl mx-auto space-y-6">
        <h1 className="text-2xl font-bold text-phosphor tracking-tight">STRESS — Traffic / Stress Test Control</h1>

        <Zone framed label="A. STRESS CONTROL">
          <ZoneBody className="flex flex-col gap-4">
            <div className="flex gap-2 mb-3">
              <Button type="button" variant="outline" className={BUTTON_BASE} disabled={isSaving || status.running} onClick={() => void runStress("start")}>
                {isSaving ? "Starting…" : "Start stress"}
              </Button>
              <Button type="button" variant="outline" className={BUTTON_BASE} disabled={!status.running} onClick={() => void runStress("stop")}>
                Stop
              </Button>
            </div>
            {stressError && <p className="text-hazard text-xs">{stressError}</p>}

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-3 text-center">
              <Stat value={status.injected} label="injected" />
              <Stat value={status.detected} label="detected" />
              <Stat value={status.blocked} label="blocked" />
              <Stat value={status.tp ?? 0} label="true+" />
              <Stat value={`${(status.accuracy ?? 0).toFixed(1)}%`} label="accuracy" />
              <Stat value={status.running ? "ON" : "OFF"} label="running" hazard={status.running} />
            </div>

            <div className="flex flex-wrap gap-x-6 gap-y-2 text-center">
              <div>
                <div className="font-medium">{accounts.length}</div>
                <div className="text-[10px] uppercase tracking-wider text-ghost">Tracked wallets</div>
              </div>
              <div>
                <div className="font-medium">{status.running ? <Uptime seconds={status.uptime_s} /> : "--"}</div>
                <div className="text-[10px] uppercase tracking-wider text-ghost">Uptime</div>
              </div>
              <div>
                <div className="font-medium">{status.running ? `${status.rate} TPS` : "--"}</div>
                <div className="text-[10px] uppercase tracking-wider text-ghost">Injection frequency</div>
              </div>
            </div>

            <div className="space-y-3">
              <p className="font-medium text-phosphor mt-3 text-sm">Seed accounts ({accounts.length})</p>
              <div className="overflow-x-auto">
                <table className="w-full text-xs data-table">
                  <thead>
                    <tr>
                      <th className="text-left">ADDRESS</th>
                      <th className="text-left">TYPE</th>
                      <th className="text-right">RISK</th>
                      <th className="text-right">BALANCE</th>
                      <th className="text-right">TXS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {accounts.map((a) => (
                      <tr key={a.address}>
                        <td>{shortAddr(a.address)}</td>
                        <td>{a.entity_type}</td>
                        <td className="text-right">{a.risk_score.toFixed(1)}</td>
                        <td className="text-right">{formatEth(a.balance_eth)}</td>
                        <td className="text-right">{a.total_transactions}</td>
                      </tr>
                    ))}
                    {accounts.length === 0 && (
                      <tr><td colSpan={5} className="text-center py-8 text-ghost text-xs">No seed accounts loaded</td></tr>
                    )}
                  </tbody>
                </table>
              </div>

              <p className="font-medium text-phosphor text-sm">Recent injected events ({events.length})</p>
              <div className="overflow-x-auto max-h-56 overflow-y-auto">
                <table className="w-full text-xs data-table">
                  <thead>
                    <tr>
                      <th className="text-left">TX</th>
                      <th className="text-left">CASE</th>
                      <th className="text-right">RISK</th>
                      <th className="text-left">HIT</th>
                      <th className="text-left">BLOCKED</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((e) => (
                      <tr key={e.tx_hash}>
                        <td>{shortAddr(e.tx_hash)}</td>
                        <td>{e.case_label}</td>
                        <td className="text-right">{e.risk_score.toFixed(1)}</td>
                        <td>{e.detected ? "yes" : "no"}</td>
                        <td>{e.blocked ? "yes" : "--"}</td>
                      </tr>
                    ))}
                    {events.length === 0 && (
                      <tr><td colSpan={5} className="text-center py-8 text-ghost text-xs">No injected events</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </ZoneBody>
        </Zone>

        <Zone framed label="B. INJECT TX ON-CHAIN">
          <ZoneBody className="flex flex-col gap-4">
            <Button type="button" className={cn(BUTTON_BASE, "text-[10px] px-2")} onClick={() => void loadTraceAccounts()}>
              Load Anvil accounts ({traceAccounts.length})
            </Button>
            <form onSubmit={doInject} className="grid grid-cols-3 gap-2 items-end">
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-ghost mb-1">From</label>
                <Input
                  value={sendForm.sender}
                  onChange={onSendChange("sender")}
                  placeholder="auto = 1st funded"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-ghost mb-1">To</label>
                <Input
                  value={sendForm.receiver}
                  onChange={onSendChange("receiver")}
                  placeholder="auto = 2nd funded"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-ghost mb-1">Amount (ETH)</label>
                <Input
                  type="number"
                  step="0.0001"
                  min={0.0001}
                  value={sendForm.amount}
                  onChange={onSendChange("amount")}
                />
              </div>
            </form>
            <Button type="submit" variant="outline" className={BUTTON_BASE} disabled={sending} onClick={doInject}>
              {sending ? "Injecting…" : "Inject on-chain TX"}
            </Button>
            {sendError && <p className="text-hazard text-xs">{sendError}</p>}
            {sendResult && (
              <div className="mt-2 space-y-2">
                <p><b className="text-phosphor">tx_hash:</b> {shortAddr(sendResult.tx_hash)}</p>
                <p><b className="text-phosphor">block:</b> #{sendResult.block_number} · <b className="text-phosphor">gas:</b> {sendResult.gas_used} · <b className="text-phosphor">chain:</b> {sendResult.chain}</p>
                <p><b className="text-phosphor">from:</b> {shortAddr(sendResult.sender)} <b className="text-phosphor">to:</b> {shortAddr(sendResult.receiver)} <b className="text-phosphor">{formatEth(sendResult.amount_eth)}</b></p>
                <pre className="bg-deck border border-frame p-2 text-xs overflow-x-auto text-phosphor">{JSON.stringify(sendResult, null, 2)}</pre>
              </div>
            )}
          </ZoneBody>
        </Zone>

        <Zone framed label="C. WALLET RISK SCAN">
          <ZoneBody className="flex flex-col gap-4">
            <form onSubmit={doScan} className="flex gap-2 items-end">
              <div className="flex-1">
                <label className="block text-[10px] uppercase tracking-wider text-ghost mb-1">Address</label>
                <Input
                  value={scanAddr}
                  onChange={(e) => setScanAddr(e.target.value)}
                  placeholder="0x ... 42 chars"
                  required
                />
              </div>
              <Button type="submit" variant="outline" className={BUTTON_BASE} disabled={scanning}>
                {scanning ? "Scanning…" : "Scan"}
              </Button>
            </form>
            {scanError && <p className="text-hazard text-xs">{scanError}</p>}
            {scanResult && (
              <div className="mt-2 space-y-2">
                <p><b className="text-phosphor">Address:</b> {scanResult.address}</p>
                <p><b className="text-phosphor">Risk level:</b> <Badge variant={riskBadgeVariant(scanResult.risk_level)} className="px-2 py-0.5">{scanResult.risk_level}</Badge></p>
                <p><b className="text-phosphor">Risk score:</b> {scanResult.risk_score?.toFixed(1)}</p>
                <p><b className="text-phosphor">Model:</b> {scanResult.model} {scanResult.cached ? "(cached)" : ""} {scanResult.blacklisted ? "BLACKLISTED" : ""}</p>
                <p><b className="text-phosphor">Tx count:</b> {scanResult.transaction_count}</p>
                {scanResult.details && (
                  <pre className="bg-deck border border-frame p-2 text-xs overflow-x-auto text-phosphor">{JSON.stringify(scanResult.details, null, 2).slice(0, 800)}</pre>
                )}
              </div>
            )}
          </ZoneBody>
        </Zone>
      </main>
      <GlobalAssistantWidget />
    </>
  );
}