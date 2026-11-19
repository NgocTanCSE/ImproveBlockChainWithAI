"use client";

import { useState } from "react";
import { useToast } from "@/lib/toast-context";
import { sendProtectedTransfer } from "@/lib/api";
import { DEMO_WALLET_ADDRESS } from "@/lib/demo";
import { cn } from "@/lib/utils";
import { Zone, ZoneBody } from "@/components/ui/zone";

export default function SendTransferPanel() {
  const [receiver, setReceiver] = useState<string>("");
  const [amount, setAmount] = useState<string>("");
  const [chain, setChain] = useState<string>("ethereum");
  const [isSending, setIsSending] = useState(false);
  const [result, setResult] = useState<{ status: string; message: string } | null>(null);
  const { notify } = useToast();

  async function handleSend() {
    if (!receiver) {
      notify("Receiver address is required", "error");
      return;
    }
    if (!amount) {
      notify("Transfer amount is required", "error");
      return;
    }
    const numeric = Number(amount);
    if (isNaN(numeric) || numeric <= 0) {
      notify("Amount must be a positive number", "error");
      return;
    }
    setIsSending(true);
    setResult(null);
    try {
      const payload = await sendProtectedTransfer(DEMO_WALLET_ADDRESS, receiver, numeric, true, chain);
      setResult({ status: payload.status ?? "success", message: payload.message ?? "Transfer succeeded" });
      notify(`Transfer ${payload.status}: ${payload.message ?? "signal sent"}`, "success");
      setReceiver("");
      setAmount("");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Transfer failed";
      setResult({ status: "error", message });
      notify(`Transfer failed: ${message}`, "error");
    } finally {
      setIsSending(false);
    }
  }

  return (
    <Zone label="SEND TRANSFER">
      <ZoneBody className="flex flex-col items-center justify-center gap-[var(--zone-gap)]">
    <div className="w-full max-w-2xl space-y-6">
      <div className="rounded-none border border-hair bg-panel p-4 md:p-5 shadow-none">
        <h3 className="font-bold text-sm text-phosphor tracking-tight mb-4 pb-3 border-b border-hair">Send Transfer</h3>
        <div className="grid gap-6">
          <div className="grid gap-4">
            <label className="flex flex-col gap-2">
              <span className="text-[11px] font-medium text-ghost uppercase tracking-wider">Receiver address</span>
              <input type="text" value={receiver} onChange={(e) => setReceiver(e.target.value)} placeholder="0x..." className="w-full h-10 rounded-none border border-hair bg-elev px-3 text-sm text-phosphor outline-none focus:border-hazard-hair transition-colors" />
            </label>
            <label className="flex flex-col gap-2">
              <span className="text-[11px] font-medium text-ghost uppercase tracking-wider">Amount (ETH)</span>
              <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" className="w-full h-10 rounded-none border border-hair bg-elev px-3 text-sm text-phosphor outline-none focus:border-hazard-hair transition-colors" />
            </label>
            <label className="flex flex-col gap-2">
              <span className="text-[11px] font-medium text-ghost uppercase tracking-wider">Chain</span>
              <select value={chain} onChange={(e) => setChain(e.target.value)} className="w-full h-10 rounded-none border border-hair bg-elev px-3 text-sm text-phosphor outline-none focus:border-hazard-hair transition-colors">
                <option value="ethereum">Ethereum</option>
                <option value="bsc">BSC</option>
                <option value="polygon">Polygon</option>
                <option value="arbitrum">Arbitrum</option>
              </select>
            </label>
          </div>

          {result && (
            <div className={cn("rounded-none p-3 text-xs font-medium border", result.status === "error" ? "border-hazard-hair bg-hazard-glass text-hazard" : "border-hazard-hair bg-hazard-glass text-hazard")}>
              {result.status}: {result.message}
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleSend()}
            disabled={isSending}
            className="w-full h-10 rounded-none bg-hazard-glass border border-hazard-hair text-hazard font-semibold text-sm transition-all hover:bg-hazard-glass disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isSending ? "Submitting..." : "Confirm and Send"}
          </button>

          <p className="text-[11px] text-ghost">
            Sent via the demo wallet {DEMO_WALLET_ADDRESS ? `${DEMO_WALLET_ADDRESS.slice(0, 6)}...${DEMO_WALLET_ADDRESS.slice(-4)}` : "–"}. Transfer is routed through the protected gateway.
          </p>
        </div>
      </div>
    </div>
      </ZoneBody>
    </Zone>
  );
}
