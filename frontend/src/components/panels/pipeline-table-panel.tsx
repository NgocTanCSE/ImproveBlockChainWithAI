"use client";

import { PipelineMetricItem, formatCompact } from "../dashboard-utils";
import { MetricBlock } from "../dashboard-utils";
import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";

function PipelineTable({ metrics, summary }: { metrics: PipelineMetricItem[]; summary: { total_points: number; avg_throughput_tps: number | null; avg_ingestion_latency_ms: number | null; avg_decode_latency_ms: number | null; last_block_number: number | null } | null }) {
  return (
    <Zone>
      <ZoneBody className="flex flex-col gap-[var(--zone-gap)]">
        <ZoneGrid cols={4} className="grid-cols-2 md:grid-cols-4">
          <ZoneCell><MetricBlock label="Points" value={summary ? formatCompact(summary.total_points) : "—"} helper="Pipeline samples" tone="slate" /></ZoneCell>
          <ZoneCell><MetricBlock label="Average TPS" value={summary?.avg_throughput_tps != null ? summary.avg_throughput_tps.toFixed(1) : "—"} helper="Throughput" tone="teal" /></ZoneCell>
          <ZoneCell><MetricBlock label="Ingest latency" value={summary?.avg_ingestion_latency_ms != null ? `${summary.avg_ingestion_latency_ms.toFixed(0)} ms` : "—"} helper="Average" tone="slate" /></ZoneCell>
          <ZoneCell><MetricBlock label="Last block" value={summary?.last_block_number != null ? formatCompact(summary.last_block_number) : "—"} helper="Latest signal" tone="slate" /></ZoneCell>
        </ZoneGrid>

        {metrics.length === 0 ? (
          <div className="empty-note">
            <p className="text-[13px] text-dim">No pipeline samples in the current window</p>
            <p className="text-[12px] text-ghost">Throughput and latency rows appear once the ingest service reports data.</p>
          </div>
        ) : (
          <div className="min-h-0 overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Chain</th>
                  <th>Block</th>
                  <th>TPS</th>
                  <th>Ingest</th>
                  <th>Decode</th>
                </tr>
              </thead>
              <tbody>
                {metrics.map((metric, index) => (
                  <tr key={index}>
                    <td className="font-mono">{metric.chain}</td>
                    <td className="font-mono">{metric.block_number ?? "—"}</td>
                    <td className="font-mono">{metric.throughput_tps != null ? metric.throughput_tps.toFixed(1) : "—"}</td>
                    <td className="font-mono">{metric.ingestion_latency_ms ?? "—"}</td>
                    <td className="font-mono">{metric.decode_latency_ms ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ZoneBody>
    </Zone>
  );
}

export default PipelineTable;