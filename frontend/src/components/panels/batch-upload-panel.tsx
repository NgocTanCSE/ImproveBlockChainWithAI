"use client";

import { useState, useRef } from "react";
import { useToast } from "@/lib/toast-context";
import { Panel } from "@/components/dashboard/dash-primitives";
import { UploadCloud } from "lucide-react";

interface TransferRow {
  sender: string;
  receiver: string;
  amount: string;
}

function parseCsvFile(csvText: string): TransferRow[] {
  const lines = csvText.trim().split("\n");
  if (lines.length < 2) return [];

  const header = lines[0].toLowerCase().split(",").map((h) => h.trim());
  const senderIdx = header.findIndex((h) => h === "sender" || h === "from_address" || h === "from");
  const receiverIdx = header.findIndex((h) => h === "receiver" || h === "to_address" || h === "to");
  const amountIdx = header.findIndex((h) => h === "amount" || h === "amount_eth" || h === "value");

  if (senderIdx === -1 || receiverIdx === -1 || amountIdx === -1) {
    throw new Error("CSV must include sender/from_address, receiver/to_address and amount/amount_eth columns");
  }

  const transfers: TransferRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",").map((c) => c.trim());
    if (cols.length > Math.max(senderIdx, receiverIdx, amountIdx)) {
      const sender = cols[senderIdx];
      const receiver = cols[receiverIdx];
      const amount = cols[amountIdx];
      if (sender && receiver && amount && sender.startsWith("0x") && receiver.startsWith("0x")) {
        transfers.push({ sender, receiver, amount });
      }
    }
  }
  return transfers;
}

function BatchUploadPanel() {
  const [file, setFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<{ processed: number; blocked: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { notify } = useToast();

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0] || null;
    setFile(selected);
    setResult(null);
  };

  const handleUpload = async () => {
    if (!file) return;
    setIsUploading(true);
    setProgress(10);
    setResult(null);

    try {
      const text = await file.text();
      setProgress(30);

      const transfers = parseCsvFile(text);
      if (transfers.length === 0) {
        throw new Error("No valid transfers were found in the file");
      }
      setProgress(50);

      const response = await fetch("/api/transfers/batch", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ transfers }),
      });

      setProgress(80);

      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.detail || body?.error || "Upload failed");
      }

      const data = await response.json();
      setProgress(100);

      const processed = data.processed || data.total || transfers.length;
      const blocked = data.blocked || 0;
      setResult({ processed, blocked });

      setTimeout(() => {
        setIsUploading(false);
        setFile(null);
        setProgress(0);
        if (fileInputRef.current) fileInputRef.current.value = "";
        notify(`Completed: ${processed} transfers processed, ${blocked} blocked.`, "success");
      }, 500);
    } catch (error) {
      console.error("Batch upload error:", error);
      setIsUploading(false);
      setProgress(0);
      const message = error instanceof Error ? error.message : "Upload failed";
      notify(`Upload failed: ${message}`, "error");
    }
  };

  return (
    <Panel padded={false}>
      <div className="flex flex-col items-center justify-center gap-4 px-6 py-16 text-center">
        <div className="flex h-14 w-14 items-center justify-center border border-frame bg-deck">
          <UploadCloud className="h-7 w-7 text-dim" />
        </div>
        <div className="flex flex-col gap-1.5">
          <h3 className="text-[17px] font-semibold text-phosphor">Upload transaction data</h3>
          <p className="max-w-md text-[13px] leading-relaxed text-dim">
            Drop a CSV file to score transfers in bulk. The file must include sender, receiver and amount columns.
          </p>
        </div>

        {isUploading ? (
          <div className="w-full max-w-md space-y-3">
            <div className="h-1.5 w-full overflow-hidden bg-hair">
              <div className="h-full bg-phosphor transition-[width]" style={{ width: `${progress}%` }} />
            </div>
            <p className="text-center font-mono text-[12px] text-dim">Processing {progress}%</p>
          </div>
        ) : result ? (
          <div className="flex flex-col items-center gap-3">
            <div className="border border-frame bg-deck px-6 py-4">
              <p className="text-[13px] font-medium text-phosphor">Upload complete</p>
              <p className="mt-1 text-[12.5px] text-dim">
                {result.processed} transfers processed, {result.blocked} blocked
              </p>
            </div>
            <button
              type="button"
              onClick={() => { setResult(null); setFile(null); if (fileInputRef.current) fileInputRef.current.value = ""; }}
              className="text-[12.5px] text-dim underline underline-offset-4 hover:text-phosphor"
            >
              Upload another file
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3">
            <label className="group cursor-pointer">
              <span className="inline-flex min-h-10 items-center border border-frame bg-panel px-5 text-[13px] font-medium text-dim transition-colors group-hover:border-phosphor/25 group-hover:text-phosphor">
                {file ? file.name : "Select CSV file"}
              </span>
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={handleFileChange}
                accept=".csv"
              />
            </label>
            {file ? (
              <button
                type="button"
                onClick={handleUpload}
                className="inline-flex min-h-10 items-center border border-hazard-hair bg-hazard-glass px-5 text-[13px] font-medium text-hazard"
              >
                Confirm and upload
              </button>
            ) : null}
            <p className="text-[11.5px] text-ghost">CSV up to 100 MB · sender, receiver, amount</p>
          </div>
        )}
      </div>
    </Panel>
  );
}

export default BatchUploadPanel;
