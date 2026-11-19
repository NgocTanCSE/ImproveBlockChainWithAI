"use client";

import { useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Upload, FileText, CheckCircle2, AlertCircle, Loader2, ArrowRight } from "lucide-react";
import { fetchAPI } from "@/lib/api";
import { useToast } from "@/lib/toast-context";
import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
import { Readout } from "@/components/ui/readout";
import { Hazbar } from "@/components/ui/hazbar";
import { Badge } from "@/components/ui/badge";

interface BatchResult {
  total: number;
  processed: number;
  blocked: number;
  failed: number;
  details: Array<{ tx: { sender: string; receiver: string; amount: string }; status: string; reason?: string; tx_hash?: string; error?: string }>;
}

function parseCsvFile(text: string): Array<{ sender: string; receiver: string; amount: string }> {
  const lines = text.trim().split("\n");
  if (lines.length < 2) return [];

  const header = lines[0].toLowerCase().split(",").map((h) => h.trim());
  const senderIdx = header.findIndex((h) => h === "from_address" || h === "sender" || h === "from");
  const receiverIdx = header.findIndex((h) => h === "to_address" || h === "receiver" || h === "to");
  const amountIdx = header.findIndex((h) => h === "amount" || h === "amount_eth" || h === "value");

  if (senderIdx === -1 || receiverIdx === -1 || amountIdx === -1) return [];

  const transfers: Array<{ sender: string; receiver: string; amount: string }> = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",").map((c) => c.trim());
    const sender = cols[senderIdx];
    const receiver = cols[receiverIdx];
    const amount = cols[amountIdx];
    if (sender?.startsWith("0x") && receiver?.startsWith("0x") && amount) {
      transfers.push({ sender: sender.toLowerCase(), receiver: receiver.toLowerCase(), amount });
    }
  }
  return transfers;
}

export default function BatchUploadPage() {
  const { notify } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<BatchResult | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setSelectedFile(file);
      setResult(null);
    }
  };

  const handleUpload = async () => {
    if (!selectedFile) return;
    setIsUploading(true);
    setProgress(10);

    try {
      const text = await selectedFile.text();
      setProgress(30);
      const transfers = parseCsvFile(text);

      if (transfers.length === 0) {
        throw new Error("No valid transfers found. CSV must have from_address, to_address, amount columns.");
      }

      setProgress(50);
      const response = await fetchAPI("/api/transfers/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transfers }),
      });

      if (!response.ok) throw new Error("Batch upload failed");
      const batchResult: BatchResult = await response.json();

      setProgress(100);
      setResult(batchResult);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Upload failed";
      notify(message, "error");
    } finally {
      setIsUploading(false);
    }
  };

  const resetUpload = () => {
    setSelectedFile(null);
    setResult(null);
    setProgress(0);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  return (
    <div className="flex flex-col gap-[var(--zone-gap)]">
      <Zone label="BATCH INGEST" meta={<Badge variant="outline">CSV</Badge>}>
        <ZoneBody className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-phosphor">Batch Data Ingestion</h1>
            <p className="mt-1 font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">
              Retrospective risk scan // historical transaction dataset
            </p>
          </div>
          <Badge variant="live">Audit logged</Badge>
        </ZoneBody>
      </Zone>

      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,.json"
        onChange={handleFileChange}
        className="hidden"
      />

      {!result ? (
        <Zone label="Upload">
          <ZoneBody className="flex flex-col items-center justify-center gap-4 py-10 text-center">
            <div className="flex h-14 w-14 items-center justify-center border border-frame bg-deck">
              <Upload className="h-6 w-6 text-dim" strokeWidth={1.5} />
            </div>

            {selectedFile ? (
              <div className="space-y-1">
                <p className="font-mono text-[0.72rem] text-phosphor">{selectedFile.name}</p>
                <p className="font-mono text-[0.6rem] uppercase tracking-[0.08em] text-ghost">
                  {(selectedFile.size / 1024).toFixed(1)} KB
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                <p className="font-mono text-[0.72rem] uppercase tracking-[0.06em] text-phosphor">
                  Select a CSV file
                </p>
                <p className="font-mono text-[0.6rem] uppercase tracking-[0.06em] text-ghost">
                  Columns: from_address, to_address, amount
                </p>
              </div>
            )}

            {isUploading ? (
              <div className="w-full max-w-sm space-y-2">
                <Hazbar value={progress} />
                <p className="flex items-center justify-center gap-2 font-mono text-[0.6rem] uppercase tracking-[0.08em] text-dim">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Processing {progress}%
                </p>
              </div>
            ) : (
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
                  Choose File
                </Button>
                {selectedFile && (
                  <Button size="sm" onClick={handleUpload}>
                    Upload &amp; Analyze
                  </Button>
                )}
              </div>
            )}
          </ZoneBody>
        </Zone>
      ) : (
        <>
          <Zone label="Result" meta={<Badge variant="safe">Complete</Badge>}>
            <ZoneBody className="flex items-center gap-3">
              <CheckCircle2 className="h-6 w-6 shrink-0 text-hazard" strokeWidth={1.75} />
              <div>
                <p className="font-mono text-[0.72rem] uppercase tracking-[0.05em] text-phosphor">
                  Upload successful
                </p>
                <p className="font-mono text-[0.6rem] uppercase tracking-[0.06em] text-ghost">
                  {result.processed} processed // {result.blocked} blocked // {result.failed} failed
                </p>
              </div>
            </ZoneBody>
          </Zone>

          <ZoneGrid cols={3} className="grid-cols-1 sm:grid-cols-3">
            <ZoneCell className="p-2.5">
              <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Processed</span>
              <Readout value={result.processed} tone="dim" className="mt-1.5" />
              <p className="mt-1 font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
                Transactions accepted
              </p>
            </ZoneCell>
            <ZoneCell className="p-2.5">
              <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Blocked</span>
              <Readout value={result.blocked} tone="hazard" className="mt-1.5" />
              <p className="mt-1 font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
                Blacklisted receivers
              </p>
            </ZoneCell>
            <ZoneCell className="p-2.5">
              <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Failed</span>
              <Readout value={result.failed} tone="dim" className="mt-1.5" />
              <p className="mt-1 font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
                Processing errors
              </p>
            </ZoneCell>
          </ZoneGrid>

          <Zone framed={false}>
            <ZoneBody className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={resetUpload}>
                Upload Another
              </Button>
              <Button size="sm" onClick={() => (window.location.href = "/user/dashboard")}>
                Go to Cockpit
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </ZoneBody>
          </Zone>
        </>
      )}

      <div className="grid grid-cols-1 gap-[var(--zone-gap)] md:grid-cols-2">
        <Zone label="CSV Format">
          <ZoneBody className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-ghost" strokeWidth={1.75} />
              <span className="font-mono text-[0.6rem] uppercase tracking-[0.06em] text-dim">
                Required headers
              </span>
            </div>
            <p className="font-mono text-[0.62rem] leading-relaxed text-ghost">
              from_address, to_address, amount. Optional: chain (default: ethereum).
            </p>
            <pre className="border border-frame bg-deck p-2 font-mono text-[0.62rem] text-dim">
{`from_address,to_address,amount
0xabc...,0xdef...,0.5`}
            </pre>
          </ZoneBody>
        </Zone>

        <Zone label="Compliance">
          <ZoneBody className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-hazard" strokeWidth={1.75} />
              <span className="font-mono text-[0.6rem] uppercase tracking-[0.06em] text-dim">
                Automatic audit logging
              </span>
            </div>
            <p className="font-mono text-[0.62rem] leading-relaxed text-ghost">
              Large batch uploads are recorded in the audit trail. Ensure all data conforms to
              GDPR and local financial privacy law.
            </p>
          </ZoneBody>
        </Zone>
      </div>
    </div>
  );
}