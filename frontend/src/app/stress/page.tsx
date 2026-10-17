"use client";
/**
 * `/stress` — Traffic / Stress Test Control Site
 *
 * Replaces the standalone `scripts/onchain_traffic_injector.py` runner with an
 * in-browser control surface that drives the *same* backend pipeline:
 *   A. Stress control  -> POST /admin/stress + GET /admin/stress/status + /events + /accounts
 *   B. Tx inject       -> POST /send   (writes a Transaction + balance row into the DB ledger;
 *                        the returned tx_hash + sender_balance_eth are used to confirm the
 *                        row persisted -> cheap "chứu"/durability check)
 *   C. Wallet risk scan -> GET /analyze/{address} (reads the risk model + indexed txs back)
 *
 * Intentionally basic styling — only this single file is touched.
 */
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { fetchJson } from "@/components/dashboard-utils";
import { authFetch } from "@/lib/auth-fetch";
import { formatEth } from "@/lib/api";

/* ------------------------------------------------------------------ types */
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

interface SendResponse {
  status?: string;
  tx_hash?: string;
  from?: string;
  to?: string;
  amount_eth?: number;
  receiver_risk_score?: number;
  warning_count?: number;
  sender_balance_eth?: number;
  message?: string;
  detail?: string;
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

/* ----------------------------------------------------------- shared helpers */
async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await authFetch(url, {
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
    : addr || "—";
}

function riskPill(level: string): string {
  const lv = String(level || "").toUpperCase();
  const map: Record<string, string> = {
    CRITICAL: "bg-red-600", HIGH: "bg-orange-600",
    MEDIUM: "bg-amber-600", LOW: "bg-slate-500",
  };
  return `inline-block px-2 py-0.5 rounded text-xs font-medium text-white ${map[lv] || "bg-slate-500"}`;
}

/* ------------------------------------------------------------------ page */
export default function StressPage() {
  /* section A — stress control */
  const [status, setStatus] = useState<StressStatus>(DEFAULT_STATUS);
  const [accounts, setAccounts] = useState<AccountOut[]>(DEFAULT_ACCOUNTS);
  const [events, setEvents] = useState<StressEvent[]>(DEFAULT_EVENTS);
  const [isSaving, setIsSaving] = useState(false);
  const [stressError, setStressError] = useState<string | null>(null);

  /* section B — on-chain tx inject via Anvil (test chứu / durability) */
  const [sendForm, setSendForm] = useState({ sender: "", receiver: "", amount: 0.01 });
  const [traceAccounts, setTraceAccounts] = useState<TraceAccount[]>([]);
  const [sendResult, setSendResult] = useState<TraceResponse | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  /* section C2 — risk scan */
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      // Push a REAL on-chain tx to the local Anvil node (test chứu / durability).
      const res = await postJson<TraceResponse>("/api/trace", sendForm);
      setSendResult(res);
    } catch (e) {
      setSendError(e instanceof Error ? e.message : "inject failed");
    } finally {
      setSending(false);
    }
  };

  const loadTraceAccounts = async () => {
    const accs = await fetchJson<TraceAccount[]>("/api/trace/accounts", []);
    setTraceAccounts(accs);
    if (accs.length >= 2 && !sendForm.sender && !sendForm.receiver) {
      setSendForm({ sender: accs[0].address, receiver: accs[1].address, amount: 0.01 });
    }
  };

  useEffect(() => {
    loadTraceAccounts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  return (
    <main className="p-6 max-w-5xl mx-auto space-y-8 font-mono text-sm">
      <h1 className="text-xl font-bold">STRESS — Traffic / Stress Test Control</h1>

      {/* ===== A. Stress control ===== */}
      <section className="border rounded p-4">
        <h2 className="font-semibold mb-2">A. Stress control</h2>
        <div className="flex gap-2 mb-3">
          <button
            className="px-3 py-1 border rounded disabled:opacity-50"
            disabled={isSaving || status.running}
            onClick={() => runStress("start")}
          >
            {isSaving ? "Starting…" : "Start stress"}
          </button>
          <button
            className="px-3 py-1 border rounded"
            disabled={!status.running}
            onClick={() => runStress("stop")}
          >
            Stop
          </button>
        </div>
        {stressError && <p className="text-red-600 text-xs mb-2">{stressError}</p>}

        <div className="grid grid-cols-3 sm:grid-cols-6 gap-3 mb-3 text-center">
          <div><div className="font-medium">{status.injected}</div><div className="text-xs opacity-60">injected</div></div>
          <div><div className="font-medium">{status.detected}</div><div className="text-xs opacity-60">detected</div></div>
          <div><div className="font-medium">{status.blocked}</div><div className="text-xs opacity-60">blocked</div></div>
          <div><div className="font-medium">{(status.tp ?? 0)}</div><div className="text-xs opacity-60">true+.</div></div>
          <div><div className="font-medium">{(status.accuracy ?? 0).toFixed(1)}%</div><div className="text-xs opacity-60">accuracy</div></div>
          <div><div className="font-medium">{status.running ? "ON" : "OFF"}</div><div className="text-xs opacity-60">running</div></div>
        </div>

        {/* Wallet count + uptime + injection frequency (user requested) */}
        <div className="flex flex-wrap gap-x-6 gap-y-2 mb-3 text-center">
          <div>
            <div className="font-medium">{accounts.length}</div>
            <div className="text-xs opacity-60">Tracked wallets</div>
          </div>
          <div>
            <div className="font-medium">
              {status.running
                ? `${String(Math.floor(status.uptime_s / 60)).padStart(2, "0")}:${String(Math.floor(status.uptime_s % 60)).padStart(2, "0")}`
                : "—"}
            </div>
            <div className="text-xs opacity-60">Uptime</div>
          </div>
          <div>
            <div className="font-medium">{status.running ? `${status.rate} TPS` : "—"}</div>
            <div className="text-xs opacity-60">Injection frequency</div>
          </div>
        </div>

        <h3 className="font-medium mt-3 mb-1">Seed accounts ({accounts.length})</h3>
        <div className="overflow-x-auto">
          <table className="border-collapse w-full text-xs">
            <thead><tr className="bg-slate-100">
              <th className="border px-1 py-0.5 text-left">Address</th>
              <th className="border px-1 py-0.5 text-left">Type</th>
              <th className="border px-1 py-0.5 text-right">Risk</th>
              <th className="border px-1 py-0.5 text-right">Balance</th>
              <th className="border px-1 py-0.5 text-right">Txs</th>
            </tr></thead>
            <tbody>
              {accounts.map((a) => (
                <tr key={a.address}>
                  <td className="border px-1">{shortAddr(a.address)}</td>
                  <td className="border px-1">{a.entity_type}</td>
                  <td className="border px-1 text-right">{a.risk_score.toFixed(1)}</td>
                  <td className="border px-1 text-right">{formatEth(a.balance_eth)}</td>
                  <td className="border px-1 text-right">{a.total_transactions}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h3 className="font-medium mt-3 mb-1">Recent injected events ({events.length})</h3>
        <div className="overflow-x-auto max-h-56 overflow-y-auto">
          <table className="border-collapse w-full text-xs">
            <thead><tr className="bg-slate-100">
              <th className="border px-1 py-0.5 text-left">Tx</th>
              <th className="border px-1 py-0.5 text-left">Case</th>
              <th className="border px-1 py-0.5 text-right">Risk</th>
              <th className="border px-1 py-0.5">Hit</th>
              <th className="border px-1 py-0.5">Blocked</th>
            </tr></thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.tx_hash}>
                  <td className="border px-1">{shortAddr(e.tx_hash)}</td>
                  <td className="border px-1">{e.case_label}</td>
                  <td className="border px-1 text-right">{e.risk_score.toFixed(1)}</td>
                  <td className="border px-1">{e.detected ? "yes" : "no"}</td>
                  <td className="border px-1">{e.blocked ? "yes" : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ===== B. On-chain TX inject (test chứu / durability) ===== */}
      <section className="border rounded p-4">
        <h2 className="font-semibold mb-2">B. Inject TX on-chain (test chứu)</h2>
        <div className="flex gap-2 mb-2">
          <button
            className="px-2 py-0.5 border rounded text-xs"
            onClick={loadTraceAccounts}
            type="button"
          >
            Load Anvil accounts ({traceAccounts.length})
          </button>
        </div>
        <form onSubmit={doInject} className="grid grid-cols-3 gap-2 items-end">
          <div>
            <label className="block text-xs opacity-60">From</label>
            <input
              className="border w-full px-1" type="text"
              value={sendForm.sender}
              onChange={(e) => setSendForm({ ...sendForm, sender: e.target.value })}
              placeholder="auto = 1st funded"
            />
          </div>
          <div>
            <label className="block text-xs opacity-60">To</label>
            <input
              className="border w-full px-1" type="text"
              value={sendForm.receiver}
              onChange={(e) => setSendForm({ ...sendForm, receiver: e.target.value })}
              placeholder="auto = 2nd funded"
            />
          </div>
          <div>
            <label className="block text-xs opacity-60">Amount (ETH)</label>
            <input
              className="border w-full px-1" type="number" step="0.0001"
              value={sendForm.amount}
              onChange={(e) => setSendForm({ ...sendForm, amount: parseFloat(e.target.value) || 0.01 })}
              min={0.0001}
            />
          </div>
        </form>
        <button
          className="mt-2 px-3 py-1 border rounded disabled:opacity-50"
          disabled={sending} onClick={doInject}
        >
          {sending ? "Injecting…" : "Inject on-chain TX"}
        </button>
        {sendError && <p className="text-red-600 text-xs mt-1">{sendError}</p>}
        {sendResult && (
          <div className="mt-2 space-y-1">
            <p><b>tx_hash:</b> {shortAddr(sendResult.tx_hash)}</p>
            <p><b>block:</b> #{sendResult.block_number} · <b>gas:</b> {sendResult.gas_used} · <b>chain:</b> {sendResult.chain}</p>
            <p><b>from:</b> {shortAddr(sendResult.sender)} → <b>to:</b> {shortAddr(sendResult.receiver)} · <b>{formatEth(sendResult.amount_eth)}</b></p>
            <pre className="bg-slate-50 border p-2 text-xs overflow-x-auto">
              {JSON.stringify(sendResult, null, 2)}
            </pre>
          </div>
        )}
      </section>

      {/* ===== C. Wallet risk scan ===== */}
      <section className="border rounded p-4">
        <h2 className="font-semibold mb-2">C. Wallet risk scan</h2>
        <form onSubmit={doScan} className="flex gap-2 items-end">
          <div className="flex-1">
            <label className="block text-xs opacity-60">Address</label>
            <input
              className="border w-full px-1" type="text"
              value={scanAddr}
              onChange={(e) => setScanAddr(e.target.value)}
              placeholder="0x… 42 chars" required
            />
          </div>
          <button className="px-3 py-1 border rounded disabled:opacity-50" disabled={scanning}>
            {scanning ? "Scanning…" : "Scan"}
          </button>
        </form>
        {scanError && <p className="text-red-600 text-xs mt-1">{scanError}</p>}
        {scanResult && (
          <div className="mt-2 space-y-1">
            <p><b>Address:</b> {scanResult.address}</p>
            <p dangerouslySetInnerHTML={{ __html: riskPill(scanResult.risk_level) }} />
            <p><b>Risk score:</b> {scanResult.risk_score?.toFixed(1)}</p>
            <p><b>Model:</b> {scanResult.model} {scanResult.cached ? "(cached)" : ""} {scanResult.blacklisted ? "• BLACKLISTED" : ""}</p>
            <p><b>Tx count:</b> {scanResult.transaction_count}</p>
            {scanResult.details && (
              <pre className="bg-slate-50 border p-2 text-xs overflow-x-auto">
                {JSON.stringify(scanResult.details, null, 2).slice(0, 800)}
              </pre>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
