"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Wallet,
  Send,
  AlertTriangle,
  ShieldCheck,
  AlertOctagon,
  Loader2,
  Clock,
  ArrowUpRight,
  ArrowDownLeft,
  CheckCircle2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/lib/toast-context";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  fetchAPI,
  fetchWalletBalance,
  fetchWalletTransactionHistory,
  sendProtectedTransfer,
  type WalletBalance,
  type WalletTransaction,
  type TransferResponse,
} from "@/lib/api";
import { formatAddress, formatEthValue, formatDate } from "@/lib/utils";
import { DEMO_WALLET_ADDRESS, DEMO_DATA_LABEL } from "@/lib/demo";
import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
import { Readout } from "@/components/ui/readout";
import { Hazbar } from "@/components/ui/hazbar";
import { Badge } from "@/components/ui/badge";
import { Empty } from "@/components/ui/empty";

const selectClass =
  "terminal-input h-8 appearance-none pr-6 uppercase tracking-[0.06em]";

export default function UserExchange() {
  const { notify } = useToast();
  const [fromWalletId] = useState(DEMO_WALLET_ADDRESS);
  const [toAddress, setToAddress] = useState("");
  const [amount, setAmount] = useState("");
  const [selectedChain, setSelectedChain] = useState("ethereum");
  const [selectedAsset, setSelectedAsset] = useState("ETH");

  const [senderBalance, setSenderBalance] = useState<WalletBalance | null>(null);
  const [senderTransactions, setSenderTransactions] = useState<WalletTransaction[]>([]);
  const [receiverRisk, setReceiverRisk] = useState<{ risk_score: number; risk_level: string } | null>(null);
  const [loading, setLoading] = useState({ balance: false, tx: false, risk: false, transfer: false });
  const [dialogs, setDialogs] = useState({ warning: false, blocked: false, success: false });
  const [transferResponse, setTransferResponse] = useState<TransferResponse | null>(null);

  const refreshData = useCallback(async () => {
    if (!fromWalletId) return;
    setLoading((prev) => ({ ...prev, balance: true, tx: true }));
    try {
      const [bal, txs] = await Promise.all([
        fetchWalletBalance(fromWalletId),
        fetchWalletTransactionHistory(fromWalletId, 10),
      ]);
      setSenderBalance(bal);
      setSenderTransactions(txs);
    } finally {
      setLoading((prev) => ({ ...prev, balance: false, tx: false }));
    }
  }, [fromWalletId]);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  useEffect(() => {
    const timer = setTimeout(async () => {
      if (toAddress.length >= 42) {
        setLoading((prev) => ({ ...prev, risk: true }));
        try {
          const res = await fetchAPI(
            `${process.env.NEXT_PUBLIC_API_URL || "/api"}/analyze/${toAddress}`,
          );
          const raw = await res.json();
          const data = raw.data || raw;
          setReceiverRisk({ risk_score: data.risk_score || 0, risk_level: data.risk_level || "UNKNOWN" });
        } catch {
          setReceiverRisk(null);
        } finally {
          setLoading((prev) => ({ ...prev, risk: false }));
        }
      } else {
        setReceiverRisk(null);
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [toAddress]);

  const handleTransfer = async (force = false) => {
    setLoading((prev) => ({ ...prev, transfer: true }));
    try {
      const res = await sendProtectedTransfer(
        fromWalletId,
        toAddress,
        parseFloat(amount),
        force,
        selectedChain,
        selectedAsset,
      );
      setTransferResponse(res);
      if (res.status === "blocked") setDialogs((d) => ({ ...d, blocked: true }));
      else if (res.status === "warning") setDialogs((d) => ({ ...d, warning: true }));
      else {
        setDialogs((d) => ({ ...d, success: true }));
        refreshData();
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : "Transfer failed", "error");
    } finally {
      setLoading((prev) => ({ ...prev, transfer: false }));
    }
  };

  const riskScore = receiverRisk?.risk_score ?? 0;
  const canSend = Boolean(toAddress && amount) && !loading.transfer;

  return (
    <div className="flex flex-col gap-[var(--zone-gap)]">
      <Zone label="EXCHANGE" meta={<Badge variant="live">{selectedChain.toUpperCase()}</Badge>}>
        <ZoneBody className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-phosphor">Send Assets</h1>
              <span
                className="border border-hazard-hair bg-hazard-glass px-2 py-0.5 font-mono text-[0.55rem] uppercase tracking-[0.06em] text-hazard"
                title="Sends from the synthetic demo wallet, not a real account"
              >
                {DEMO_DATA_LABEL}
              </span>
            </div>
            <p className="mt-1 font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">
              Pre-flight risk screening // protected transfer
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={selectedChain}
              onChange={(e) => setSelectedChain(e.target.value)}
              className={selectClass}
            >
              <option value="ethereum">Ethereum</option>
              <option value="bsc">BSC Network</option>
            </select>
            <select
              value={selectedAsset}
              onChange={(e) => setSelectedAsset(e.target.value)}
              className={selectClass}
            >
              {selectedChain === "ethereum" ? (
                <>
                  <option>ETH</option>
                  <option>USDT</option>
                </>
              ) : (
                <>
                  <option>BNB</option>
                  <option>USDT</option>
                </>
              )}
            </select>
          </div>
        </ZoneBody>
      </Zone>

      <div className="grid grid-cols-1 gap-[var(--zone-gap)] lg:grid-cols-12">
        <Zone label="Transfer" className="lg:col-span-7">
          <ZoneBody className="flex flex-col gap-4">
            <div className="space-y-1.5">
              <Label className="font-mono text-[0.6rem] uppercase tracking-[0.06em] text-ghost">
                Recipient address
              </Label>
              <div className="relative">
                <Input
                  placeholder="0x..."
                  value={toAddress}
                  onChange={(e) => setToAddress(e.target.value)}
                  className="h-11 font-mono text-[0.72rem]"
                />
                {loading.risk && (
                  <Loader2 className="absolute right-3 top-3.5 h-4 w-4 animate-spin text-dim" />
                )}
              </div>
              {receiverRisk && (
                <div
                  className={`flex items-center gap-2 border px-2.5 py-1.5 font-mono text-[0.6rem] uppercase tracking-[0.05em] ${
                    riskScore > 80
                      ? "border-hazard-hair bg-hazard-glass text-hazard"
                      : "border-frame bg-deck text-dim"
                  }`}
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  AI risk {riskScore}% // {receiverRisk.risk_level}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="font-mono text-[0.6rem] uppercase tracking-[0.06em] text-ghost">
                  Amount
                </Label>
                <span className="font-mono text-[0.6rem] text-ghost">
                  Balance {senderBalance?.balance_eth.toFixed(4)} {selectedAsset}
                </span>
              </div>
              <div className="relative">
                <Input
                  type="number"
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="h-12 pr-16 font-mono text-xl font-bold"
                />
                <span className="absolute right-3 top-3 font-mono text-[0.65rem] uppercase tracking-[0.06em] text-ghost">
                  {selectedAsset}
                </span>
              </div>
            </div>

            <Button
              onClick={() => handleTransfer()}
              disabled={!canSend}
              className="h-11 w-full"
            >
              {loading.transfer ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  <Send className="h-4 w-4" />
                  Confirm Transfer
                </>
              )}
            </Button>

            <div className="border-t border-hair pt-2 font-mono text-[0.55rem] uppercase leading-relaxed tracking-[0.08em] text-ghost">
              Every transfer is scored before broadcast. High-risk destinations trigger a
              warning or hard block. Three ignored warnings freeze the wallet.
            </div>
          </ZoneBody>
        </Zone>

        <div className="flex flex-col gap-[var(--zone-gap)] lg:col-span-5">
          <Zone label="Portfolio">
            <ZoneGrid cols={2}>
              <ZoneCell className="p-2.5">
                <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">
                  Available
                </span>
                <Readout
                  value={`${senderBalance?.balance_eth.toFixed(2) ?? "0.00"}`}
                  unit={selectedAsset}
                  className="mt-1.5"
                />
              </ZoneCell>
              <ZoneCell className="p-2.5">
                <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">
                  Network
                </span>
                <Readout value={selectedChain === "ethereum" ? "ETH" : "BSC"} tone="dim" className="mt-1.5" />
              </ZoneCell>
            </ZoneGrid>
          </Zone>

          <Zone label="Recent Activity" meta={<Clock className="h-3 w-3 text-ghost" />} className="min-h-0 flex-1">
            <ZoneBody className="max-h-[360px] overflow-y-auto p-0">
              {loading.tx ? (
                <div className="space-y-2 p-3">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-9 animate-pulse bg-elev" />
                  ))}
                </div>
              ) : senderTransactions.length === 0 ? (
                <Empty message="No recent activity" />
              ) : (
                senderTransactions.map((tx) => (
                  <div
                    key={tx.tx_hash}
                    className="flex items-center justify-between gap-2 border-b border-hair px-3 py-2 last:border-b-0"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {tx.direction === "sent" ? (
                        <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-hazard" />
                      ) : (
                        <ArrowDownLeft className="h-3.5 w-3.5 shrink-0 text-dim" />
                      )}
                      <div className="min-w-0">
                        <p className="truncate font-mono text-[0.62rem] text-dim">
                          {formatAddress(tx.counterparty)}
                        </p>
                        <p className="font-mono text-[0.55rem] text-ghost">
                          {formatDate(tx.timestamp || new Date().toISOString())}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 font-mono text-[0.65rem] font-bold ${
                        tx.direction === "sent" ? "text-hazard" : "text-phosphor"
                      }`}
                    >
                      {tx.direction === "sent" ? "-" : "+"}
                      {formatEthValue(tx.value_eth || 0)}
                    </span>
                  </div>
                ))
              )}
            </ZoneBody>
          </Zone>
        </div>
      </div>

      <Dialog open={dialogs.blocked} onOpenChange={(v) => setDialogs((d) => ({ ...d, blocked: v }))}>
        <DialogContent>
          <DialogHeader>
            <div className="mb-3 flex h-14 w-14 items-center justify-center border border-hazard-hair bg-hazard-glass">
              <AlertOctagon className="h-7 w-7 text-hazard" />
            </div>
            <DialogTitle className="text-hazard">Transfer Blocked</DialogTitle>
            <DialogDescription>{transferResponse?.message}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              onClick={() => setDialogs((d) => ({ ...d, blocked: false }))}
              className="w-full"
            >
              Understood
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialogs.success} onOpenChange={(v) => setDialogs((d) => ({ ...d, success: v }))}>
        <DialogContent>
          <DialogHeader>
            <div className="mb-3 flex h-14 w-14 items-center justify-center border border-frame bg-deck">
              <CheckCircle2 className="h-7 w-7 text-dim" />
            </div>
            <DialogTitle>Transfer Broadcast</DialogTitle>
            <DialogDescription>Funds have been sent securely.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDialogs((d) => ({ ...d, success: false }))}
              className="w-full"
            >
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialogs.warning} onOpenChange={(v) => setDialogs((d) => ({ ...d, warning: v }))}>
        <DialogContent>
          <DialogHeader>
            <div className="mb-3 flex h-14 w-14 items-center justify-center border border-hazard-hair bg-hazard-glass">
              <ShieldCheck className="h-7 w-7 text-hazard" />
            </div>
            <DialogTitle className="text-hazard">Risk Warning</DialogTitle>
            <DialogDescription>{transferResponse?.message}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {transferResponse?.warning_text && (
              <p className="border border-frame bg-deck p-2 font-mono text-[0.62rem] leading-relaxed text-dim">
                {transferResponse.warning_text}
              </p>
            )}
            {receiverRisk && <Hazbar value={riskScore} label="Destination hazard" />}
          </div>
          <DialogFooter className="gap-2 sm:justify-between">
            <Button
              variant="outline"
              onClick={() => setDialogs((d) => ({ ...d, warning: false }))}
              className="flex-1"
            >
              Cancel
            </Button>
            <Button onClick={() => handleTransfer(true)} className="flex-1">
              Proceed Anyway
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}