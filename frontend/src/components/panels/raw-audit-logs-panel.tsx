"use client";

import { useMemo, useState } from "react";
import { RefreshCcw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import LogVolumeTrend from "./log-volume-trend";

export default function RawAuditLogsPanel({ logs, onRefresh }: { logs: any[]; onRefresh: () => void }) {
  const [filterId, setFilterId] = useState("");

  const filteredLogs = useMemo(() => {
    if (!filterId) return logs;
    return logs.filter(log => 
      (log.correlation_id && log.correlation_id.includes(filterId)) || 
      (log.details?.correlation_id && log.details.correlation_id.includes(filterId))
    );
  }, [logs, filterId]);

  return (
    <div className="space-y-4">
      <div className="rounded-none border border-border-weak bg-bg-elevated/15 p-6 mb-4">
        <h3 className="text-xs font-bold text-text-primary uppercase tracking-widest mb-4">System Activity Trend</h3>
        <LogVolumeTrend logs={logs} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-text-primary" />
          <Input 
            placeholder="Trace by ID (Correlation ID)..." 
            value={filterId}
            onChange={(e) => setFilterId(e.target.value)}
            className="pl-10 bg-bg-elevated border-border-weak rounded-none text-xs"
          />
        </div>
        <Button variant="ghost" size="sm" onClick={onRefresh} className="text-text-muted hover:text-text-primary">
          <RefreshCcw className="h-4 w-4 mr-2" /> Refresh Logs
        </Button>
      </div>
      <div className="overflow-hidden rounded-none border border-border-weak">
        <table className="min-w-full border-t-2 border-border-weak text-sm">
          <thead className="bg-bg-panel text-text-muted">
            <tr>
              <th className="px-4 py-3 text-left font-medium">Timestamp</th>
              <th className="px-4 py-3 text-left font-medium">Trace ID</th>
              <th className="px-4 py-3 text-left font-medium">Action</th>
              <th className="px-4 py-3 text-left font-medium">Actor</th>
              <th className="px-4 py-3 text-left font-medium">Details</th>
            </tr>
          </thead>
          <tbody className="border-t-2 border-border-weak bg-bg-panel text-text-primary">
            {filteredLogs.length > 0 ? filteredLogs.map((log, i) => (
              <tr key={i} className="hover:bg-bg-elevated transition-colors">
                <td className="px-4 py-3 whitespace-nowrap text-xs text-text-primary">{new Date(log.timestamp).toLocaleTimeString()}</td>
                <td className="px-4 py-3 font-mono text-[10px] text-text-secondary/30">{log.correlation_id || log.details?.correlation_id || "N/A"}</td>
                <td className="px-4 py-3 font-semibold text-text-secondary">{log.action_type || log.log_type}</td>
                <td className="px-4 py-3 text-text-muted text-xs">{log.user_identifier || "system"}</td>
                <td className="px-4 py-3 max-w-md truncate text-text-secondary">{log.message || JSON.stringify(log.details)}</td>
              </tr>
            )) : (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-text-primary italic">No logs match your trace ID.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
