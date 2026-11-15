


"use client";

import { fetchAPI } from "@/lib/api";

import React, { useState, useEffect, useCallback } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RefreshCw } from "lucide-react";

interface SystemStatus {
  timestamp: string;
  database: {
    url: string;
    health: {
      status: string;
      error: string | null;
    };
  };
  ai_service: {
    provider: string;
    cloudflare_model: string;
    cloudflare_api_token_configured: boolean;
    cloudflare_token_configured: boolean;
  };
  seed_data: Record<string, number>;
  endpoints: Record<
    string,
    {
      total_calls: number;
      success_count: number;
      error_count: number;
      last_status_code: number | null;
      last_error: string | null;
      last_called: string | null;
    }
  >;
  recent_errors: any[];
}

interface DiagnosticLog {
  timestamp: string;
  type: "info" | "warning" | "error" | "api_call" | "api_error" | "seed_data" | "database" | "ai_service";
  message: string;
  details: Record<string, any>;
  status_code: number | null;
  endpoint: string | null;
}

export default function AdminDiagnosticsDashboard() {
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
  const [logs, setLogs] = useState<DiagnosticLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedLogType, setSelectedLogType] = useState<string | null>(null);

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetchAPI("/api/admin/diagnostics/status");
      const data = await response.json();
      setSystemStatus(data);
    } catch (error) {
      console.error("Failed to fetch diagnostics status:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchLogs = useCallback(async () => {
    try {
      const url = selectedLogType
        ? `/api/admin/diagnostics/logs?limit=100&log_type=${selectedLogType}`
        : "/api/admin/diagnostics/logs?limit=100";
      const response = await fetchAPI(url);
      const data = await response.json();
      setLogs(data.logs || []);
    } catch (error) {
      console.error("Failed to fetch logs:", error);
    }
  }, [selectedLogType]);

  const clearLogs = async () => {
    if (!confirm("Are you sure you want to clear all diagnostic logs?")) return;
    try {
      await fetchAPI("/api/admin/diagnostics/logs", { method: "DELETE" });
      await fetchLogs();
    } catch (error) {
      console.error("Failed to clear logs:", error);
    }
  };

  useEffect(() => {
    fetchStatus();
    fetchLogs();
    const interval = setInterval(() => {
      fetchStatus();
      fetchLogs();
    }, 5000);
    return () => clearInterval(interval);
  }, [fetchStatus, fetchLogs]);

  if (!systemStatus) {
    return (
      <div className="flex items-center justify-center h-96">
        <div className="text-center">
          <p className="text-text-muted">Loading diagnostics...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6">
      <div className="flex justify-between items-center">
        <h1 className="text-3xl font-bold text-text-primary">System Diagnostics</h1>
        <Button onClick={fetchStatus} variant="outline" size="sm">
          <RefreshCw className="w-4 h-4 mr-2" />
          Refresh
        </Button>
      </div>

      <Tabs defaultValue="overview" className="w-full">
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="seed">Seed Data</TabsTrigger>
          <TabsTrigger value="endpoints">Endpoints</TabsTrigger>
          <TabsTrigger value="logs">Logs</TabsTrigger>
        </TabsList>

        {}
        <TabsContent value="overview" className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Database Status</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-center gap-2">
                  <Badge
                    variant={systemStatus.database.health.status === "connected" ? "default" : "destructive"}
                  >
                    {systemStatus.database.health.status}
                  </Badge>
                  <span className="text-xs text-text-muted">{systemStatus.database.url}</span>
                </div>
                {systemStatus.database.health.error && (
                  <p className="text-xs text-text-muted mt-2">{systemStatus.database.health.error}</p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm">AI Service (Cloudflare Workers AI)</CardTitle>
              </CardHeader>
              <CardContent>
                <Badge variant={systemStatus.ai_service.cloudflare_token_configured ? "default" : "secondary"}>
                  {systemStatus.ai_service.cloudflare_token_configured ? "Configured" : "Not Configured"}
                </Badge>
                <p className="text-xs text-text-muted mt-2">
                  {systemStatus.ai_service.cloudflare_token_configured
                    ? `Model: ${systemStatus.ai_service.cloudflare_model}`
                    : "Sparse mode — calculator-reasoning fallback used for neural queries"}
                </p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Recent Errors</CardTitle>
              <CardDescription>{systemStatus.recent_errors.length} errors in recent logs</CardDescription>
            </CardHeader>
            <CardContent>
              {systemStatus.recent_errors.length === 0 ? (
                <p className="text-sm text-text-muted">✓ No recent errors</p>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {systemStatus.recent_errors.map((error, idx) => (
                    <div key={idx} className="p-2 bg-bg-elevated rounded border border-border-weak">
                      <p className="text-xs font-mono text-text-primary">{error.message}</p>
                      <p className="text-xs text-text-muted">{error.endpoint}</p>
                      <p className="text-xs text-text-primary">{new Date(error.timestamp).toLocaleString()}</p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {}
        <TabsContent value="seed" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Seed Data Counts</CardTitle>
              <CardDescription>Total records per table</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                {Object.entries(systemStatus.seed_data).map(([key, count]) => (
                  <div key={key} className="p-3 bg-bg-elevated rounded border border-border-weak">
                    <p className="text-xs text-text-muted capitalize">{key.replace(/_/g, " ")}</p>
                    <p className="text-2xl font-bold text-text-secondary">{count}</p>
                  </div>
                ))}
              </div>

              <div className="mt-4 p-3 bg-bg-elevated border border-border-weak rounded">
                <p className="text-xs text-text-secondary">
                  ℹ️ Production-Grade Seed: ~1000 wallets, ~5000 transactions, ~150 alerts, ~60 blocked transfers, ~120 nodes, ~500 metrics
                </p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {}
        <TabsContent value="endpoints" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>API Endpoint Statistics</CardTitle>
              <CardDescription>Call counts, success/error rates, last response</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-2 max-h-96 overflow-y-auto">
                {Object.entries(systemStatus.endpoints).map(([endpoint, stats]) => (
                  <div key={endpoint} className="p-3 bg-bg-elevated rounded border border-border-weak">
                    <div className="flex justify-between items-start">
                      <div className="flex-1">
                        <p className="text-sm font-mono text-text-muted">{endpoint}</p>
                        <p className="text-xs text-text-muted">
                          Total: {stats.total_calls} | Success: {stats.success_count} | Errors: {stats.error_count}
                        </p>
                        {stats.last_status_code && (
                          <Badge
                            className="mt-2"
                            variant={stats.last_status_code < 400 ? "default" : "destructive"}
                          >
                            {stats.last_status_code}
                          </Badge>
                        )}
                        {stats.last_error && <p className="text-xs text-text-muted mt-2">{stats.last_error}</p>}
                        {stats.last_called && (
                          <p className="text-xs text-text-primary mt-2">
                            Last: {new Date(stats.last_called).toLocaleTimeString()}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {}
        <TabsContent value="logs" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Diagnostic Logs</CardTitle>
              <CardDescription>{logs.length} recent log entries</CardDescription>
              <div className="flex gap-2 mt-4 flex-wrap">
                <Button
                  size="sm"
                  variant={selectedLogType === null ? "default" : "outline"}
                  onClick={() => setSelectedLogType(null)}
                >
                  All
                </Button>
                {["info", "warning", "error", "api_call", "api_error", "ai_service", "database"].map((type) => (
                  <Button
                    key={type}
                    size="sm"
                    variant={selectedLogType === type ? "default" : "outline"}
                    onClick={() => setSelectedLogType(type)}
                  >
                    {type}
                  </Button>
                ))}
                <Button size="sm" variant="destructive" onClick={clearLogs} className="ml-auto">
                  Clear All Logs
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <div className="space-y-2 max-h-96 overflow-y-auto font-mono text-xs">
                {logs.length === 0 ? (
                  <p className="text-text-muted">No logs</p>
                ) : (
                  logs.map((log, idx) => (
                    <div
                      key={idx}
                      className={`p-2 rounded border ${log.type === "error" || log.type === "api_error"
                        ? "bg-bg-elevated border-border-weak text-text-primary"
                        : log.type === "warning"
                          ? "bg-bg-elevated border-border-weak text-text-primary"
                          : "bg-bg-elevated/15 border-border-weak text-text-primary"
                        }`}
                    >
                      <div className="flex justify-between">
                        <span>{log.message}</span>
                        <span className="text-text-primary">{new Date(log.timestamp).toLocaleTimeString()}</span>
                      </div>
                      {log.endpoint && <p className="text-text-muted mt-1">{log.endpoint}</p>}
                      {log.status_code && <p className="text-text-muted mt-1">Status: {log.status_code}</p>}
                      {Object.keys(log.details).length > 0 && (
                        <pre className="text-text-primary mt-1 text-[10px] overflow-auto max-h-20">
                          {JSON.stringify(log.details, null, 2)}
                        </pre>
                      )}
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}


