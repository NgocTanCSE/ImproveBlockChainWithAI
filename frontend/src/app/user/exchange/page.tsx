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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
  authFetch,
  fetchWalletBalance,
  fetchWalletTransactionHistory,
  sendProtectedTransfer,
  type WalletBalance,
  type WalletTransaction,
  type TransferResponse,
} from "@/lib/api";
import { formatAddress, formatEthValue, formatDate } from "@/lib/utils";
import { useAuth } from "@/lib/auth-context";

export default function UserExchange() {
  const { user } = useAuth();
  const { notify } = useToast();
  const [fromWalletId, setFromWalletId] = useState("");
  const [toAddress, setToAddress] = useState("");
  const [amount, setAmount] = useState("");
  const [selectedChain, setSelectedChain] = useState("ethereum");
  const [selectedAsset, setSelectedAsset] = useState("ETH");

  // State
  const [senderBalance, setSenderBalance] = useState<WalletBalance | null>(null);
  const [senderTransactions, setSenderTransactions] = useState<WalletTransaction[]>([]);
  const [receiverRisk, setReceiverRisk] = useState<{ risk_score: number; risk_level: string } | null>(null);
  const [loading, setLoading] = useState({ balance: false, tx: false, risk: false, transfer: false });
  const [dialogs, setDialogs] = useState({ warning: false, blocked: false, success: false });
  const [transferResponse, setTransferResponse] = useState<TransferResponse | null>(null);

  useEffect(() => {
    if (user?.wallet_address) setFromWalletId(user.wallet_address);
  }, [user]);

  // Fetch balance and transactions
  const refreshData = useCallback(async () => {
    if (!fromWalletId) return;
    setLoading(prev => ({ ...prev, balance: true, tx: true }));
    try {
      const [bal, txs] = await Promise.all([
        fetchWalletBalance(fromWalletId),
        fetchWalletTransactionHistory(fromWalletId, 10)
      ]);
      setSenderBalance(bal);
      setSenderTransactions(txs);
    } finally {
      setLoading(prev => ({ ...prev, balance: false, tx: false }));
    }
  }, [fromWalletId]);

  useEffect(() => { refreshData(); }, [refreshData]);

  // Real-time risk check
  useEffect(() => {
    const timer = setTimeout(async () => {
      if (toAddress.length >= 42) {
        setLoading(prev => ({ ...prev, risk: true }));
        try {
          // Use common API for risk check
          const res = await authFetch(`${process.env.NEXT_PUBLIC_API_URL || "/api"}/analyze/${toAddress}`);
          const raw = await res.json();
          const data = raw.data || raw;
          setReceiverRisk({ risk_score: data.risk_score || 0, risk_level: data.risk_level || "UNKNOWN" });
        } catch {
          setReceiverRisk(null);
        } finally {
          setLoading(prev => ({ ...prev, risk: false }));
        }
      } else {
        setReceiverRisk(null);
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [toAddress]);

  const handleTransfer = async (force = false) => {
    setLoading(prev => ({ ...prev, transfer: true }));
    try {
      const res = await sendProtectedTransfer(
        fromWalletId,
        toAddress,
        parseFloat(amount),
        force,
        selectedChain,
        selectedAsset
      );
      setTransferResponse(res);
      if (res.status === "blocked") setDialogs(d => ({ ...d, blocked: true }));
      else if (res.status === "warning") setDialogs(d => ({ ...d, warning: true }));
      else {
        setDialogs(d => ({ ...d, success: true }));
        refreshData();
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : "Transfer failed", "error");
    } finally {
      setLoading(prev => ({ ...prev, transfer: false }));
    }
  };

  return (
    <div className="min-h-screen bg-bg-primary text-text-primary">
      <header className="border-b border-border-weak bg-bg-primary/40  sticky top-0 z-50">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-none bg-accent-green ">
              <ShieldCheck className="h-6 w-6 text-text-primary" />
            </div>
            <span className="text-xl font-bold">Sentinel <span className="text-text-secondary">Wallet</span></span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl p-6 grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left: Transfer Form */}
        <div className="lg:col-span-7 space-y-6">
          <div className="flex items-center justify-between">
            <h1 className="text-3xl font-bold">Send Assets</h1>
            <div className="flex gap-2">
              <select value={selectedChain} onChange={e => setSelectedChain(e.target.value)} className="bg-bg-elevated border border-border-weak rounded-none px-3 py-1 text-xs">
                <option value="ethereum">Ethereum</option>
                <option value="bsc">BSC Network</option>
              </select>
              <select value={selectedAsset} onChange={e => setSelectedAsset(e.target.value)} className="bg-bg-elevated border border-border-weak rounded-none px-3 py-1 text-xs">
                {selectedChain === "ethereum" ? <><option>ETH</option><option>USDT</option></> : <><option>BNB</option><option>USDT</option></>}
              </select>
            </div>
          </div>

          <div className="bg-bg-elevated border border-border-weak rounded-none p-8 space-y-6 ">
            <div className="space-y-2">
              <Label className="text-text-muted">Recipient Address</Label>
              <div className="relative">
                <Input placeholder="0x..." value={toAddress} onChange={e => setToAddress(e.target.value)} className="h-14 bg-bg-panel border-border-weak rounded-none font-mono" />
                {loading.risk && <Loader2 className="absolute right-4 top-4 h-6 w-6  text-text-secondary" />}
              </div>
              {receiverRisk && (
                <div className={`p-3 rounded-none border flex items-center gap-2 text-xs font-bold uppercase tracking-wider ${receiverRisk.risk_score > 80 ? "bg-red-500/10 border-border-weak text-accent-red" : "bg-bg-elevated border-border-weak text-text-secondary"}`}>
                  <AlertTriangle className="h-4 w-4" /> AI Risk: {receiverRisk.risk_score}% ({receiverRisk.risk_level})
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <Label className="text-text-muted">Amount</Label>
                <span className="text-text-primary">Balance: {senderBalance?.balance_eth.toFixed(4)} {selectedAsset}</span>
              </div>
              <div className="relative">
                <Input type="number" placeholder="0.00" value={amount} onChange={e => setAmount(e.target.value)} className="h-14 bg-bg-panel border-border-weak rounded-none text-2xl font-bold" />
                <span className="absolute right-6 top-4 font-bold text-text-primary">{selectedAsset}</span>
              </div>
            </div>

            <Button onClick={() => handleTransfer()} disabled={loading.transfer || !toAddress || !amount} className="h-14 w-full rounded-none bg-accent-green hover:bg-bg-elevated text-text-primary text-lg font-black  transition-all active:scale-[0.98]">
              {loading.transfer ? <Loader2 className="h-6 w-6 " /> : <><Send className="mr-2 h-5 w-5" /> Confirm Transfer</>}
            </Button>
          </div>
        </div>

        {/* Right: Portfolio & History */}
        <div className="lg:col-span-5 space-y-6">
          <Card className="bg-bg-elevated border-border-weak rounded-none overflow-hidden">
            <CardHeader className="bg-bg-elevated border-b border-border-weak p-6">
              <CardTitle className="text-lg font-bold flex items-center gap-2"><Wallet className="h-5 w-5 text-text-secondary" /> Portfolio</CardTitle>
            </CardHeader>
            <CardContent className="p-8 text-center">
              <div className="inline-block p-6 rounded-none bg-bg-elevated ring-1 ring-teal-500/15 mb-4">
                <span className="text-4xl font-black">{senderBalance?.balance_eth.toFixed(2)}</span>
              </div>
              <p className="text-xs font-bold text-text-secondary tracking-[0.2em] uppercase">Current {selectedAsset} Holdings</p>
            </CardContent>
          </Card>

          <Card className="bg-bg-elevated border-border-weak rounded-none overflow-hidden">
            <CardHeader className="bg-bg-elevated border-b border-border-weak p-6">
              <CardTitle className="text-lg font-bold flex items-center gap-2"><Clock className="h-5 w-5 text-text-primary" /> Activity</CardTitle>
            </CardHeader>
<CardContent className="p-0 max-h-[400px] overflow-y-auto">
               {senderTransactions?.map(tx => (
                 <div key={tx.tx_hash} className="p-4 border-b border-border-weak hover:bg-bg-elevated flex items-center justify-between">
                   <div className="flex items-center gap-3">
                     {tx.direction === "sent" ? <ArrowUpRight className="text-text-primary h-5 w-5" /> : <ArrowDownLeft className="text-text-secondary h-5 w-5" />}
                     <div>
                       <p className="text-xs font-mono text-text-secondary">{formatAddress(tx.counterparty)}</p>
                       <p className="text-[10px] text-text-primary">{formatDate(tx.timestamp || new Date().toISOString())}</p>
                     </div>
                   </div>
                   <span className={`font-bold ${tx.direction === "sent" ? "text-text-primary" : "text-text-secondary"}`}>
                      {tx.direction === "sent" ? "-" : "+"}{formatEthValue(tx.value_eth || 0)}
                   </span>
                 </div>
               ))}
            </CardContent>
          </Card>
        </div>
      </main>

      {/* Dialogs */}
      <Dialog open={dialogs.blocked} onOpenChange={v => setDialogs(d => ({ ...d, blocked: v }))}>
        <DialogContent className="bg-bg-panel border-red-900/20 rounded-none">
          <DialogHeader className="items-center text-center">
            <div className="h-20 w-24 rounded-none bg-red-500/10 flex items-center justify-center mb-4"><AlertOctagon className="h-12 w-12 text-accent-red" /></div>
            <DialogTitle className="text-2xl font-black text-accent-red uppercase">Transfer Blocked</DialogTitle>
            <DialogDescription className="text-text-muted">{transferResponse?.message}</DialogDescription>
          </DialogHeader>
          <DialogFooter><Button onClick={() => setDialogs(d => ({ ...d, blocked: false }))} className="w-full h-12 rounded-none bg-red-500 hover:bg-red-400 text-text-primary">Understood</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialogs.success} onOpenChange={v => setDialogs(d => ({ ...d, success: v }))}>
        <DialogContent className="bg-bg-panel border-teal-900/20 rounded-none">
          <DialogHeader className="items-center text-center">
            <div className="h-20 w-24 rounded-none bg-bg-elevated flex items-center justify-center mb-4"><CheckCircle2 className="h-12 w-12 text-text-secondary" /></div>
            <DialogTitle className="text-2xl font-black text-text-secondary uppercase">Success</DialogTitle>
            <DialogDescription className="text-text-muted">Funds have been sent securely.</DialogDescription>
          </DialogHeader>
          <DialogFooter><Button onClick={() => setDialogs(d => ({ ...d, success: false }))} className="w-full h-12 rounded-none bg-accent-green hover:bg-bg-elevated text-text-primary font-bold">Done</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      
      {/* Warning Dialog */}
      <Dialog open={dialogs.warning} onOpenChange={v => setDialogs(d => ({ ...d, warning: v }))}>
        <DialogContent className="bg-bg-panel border-amber-900/20 rounded-none">
          <DialogHeader className="items-center text-center">
            <div className="h-20 w-24 rounded-none bg-bg-elevated flex items-center justify-center mb-4"><AlertTriangle className="h-12 w-12 text-text-secondary" /></div>
            <DialogTitle className="text-2xl font-black text-text-secondary uppercase">Risk Warning</DialogTitle>
            <DialogDescription className="text-text-muted">{transferResponse?.message}</DialogDescription>
          </DialogHeader>
          <p className="text-xs text-center text-text-secondary/40 font-medium">{transferResponse?.warning_text}</p>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDialogs(d => ({ ...d, warning: false }))} className="flex-1 rounded-none">Cancel</Button>
            <Button onClick={() => handleTransfer(true)} className="flex-1 rounded-none bg-accent-red hover:bg-bg-elevated text-text-primary font-bold">Proceed Anyway</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
