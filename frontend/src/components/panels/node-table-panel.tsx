"use client";

import { useState, useEffect } from "react";
import { NodeEndpointItem, EmptyState, unwrapPayload } from "../dashboard-utils";
import { useToast } from "@/lib/toast-context";
import { authFetch } from "@/lib/auth-fetch";

function NodeTable({ nodes }: { nodes: NodeEndpointItem[] }) {
  const { notify } = useToast();
  const [mutableNodes, setMutableNodes] = useState(nodes);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    setMutableNodes(nodes);
  }, [nodes]);

  async function reloadNodes() {
    const response = await authFetch("/api/ops/system/node-endpoints?only_active=true");
    if (!response.ok) throw new Error("Failed to reload node endpoints");
    const payload = await response.json();
    const data = unwrapPayload<{ items: NodeEndpointItem[] }>(payload);
    setMutableNodes(data.items || []);
  }

  async function handleCreateNode() {
    const providerName = window.prompt("Provider name", "Manual Node");
    if (!providerName || !providerName.trim()) return;
    const chain = window.prompt("Chain", "ethereum");
    if (!chain || !chain.trim()) return;
    const endpointUrl = window.prompt("Endpoint URL", "https://example-node.local/rpc");
    if (!endpointUrl || !endpointUrl.trim()) return;
    const protocol = (window.prompt("Protocol (http/websocket)", "http") || "http").toLowerCase();
    if (!["http", "websocket"].includes(protocol)) {
      notify("Protocol phải là http hoặc websocket", "error");
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await authFetch("/api/ops/system/node-endpoints", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider_name: providerName.trim(),
          chain: chain.trim(),
          endpoint_url: endpointUrl.trim(),
          protocol,
          priority: 100,
          is_active: true,
        }),
      });
      if (!response.ok) {
        const message = await response.text();
        throw new Error(message || "Failed to create node endpoint");
      }
      await reloadNodes();
      notify("Node endpoint created", "success");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to create node endpoint";
      notify(message, "error");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleUpdateHealth(node: NodeEndpointItem, healthStatus: "healthy" | "degraded" | "down" | "unknown") {
    setIsSubmitting(true);
    try {
      const lastError = healthStatus === "down" ? (window.prompt("Last error (optional)") ?? "") : "";
      const response = await authFetch(`/api/ops/system/node-endpoints/${encodeURIComponent(node.id)}/health`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          health_status: healthStatus,
          last_error: lastError || null,
        }),
      });
      if (!response.ok) {
        const message = await response.text();
        throw new Error(message || "Failed to update node health");
      }

      setMutableNodes((previous) =>
        previous.map((item) =>
          item.id === node.id
            ? {
              ...item,
              health_status: healthStatus,
              last_error: healthStatus === "down" ? (lastError || item.last_error) : null,
              last_checked_at: new Date().toISOString(),
            }
            : item
        )
      );
      notify(`Node ${node.provider_name} health -> ${healthStatus.toUpperCase()}`, "success");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to update node health";
      notify(message, "error");
    } finally {
      setIsSubmitting(false);
    }
  }

  if (!mutableNodes.length) {
    return (
      <div className="space-y-3">
        <button
          type="button"
          disabled={isSubmitting}
          onClick={() => void handleCreateNode()}
          className="inline-flex items-center rounded-none border-white/15 bg-bg-elevated px-3 py-2 text-xs font-medium text-text-primary transition hover:border-white/40 disabled:opacity-60"
        >
          Add node endpoint
        </button>
        <EmptyState message="No node records to display." />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        disabled={isSubmitting}
        onClick={() => void handleCreateNode()}
        className="inline-flex items-center rounded-none border-white/15 bg-bg-elevated px-3 py-2 text-xs font-medium text-text-primary transition hover:border-white/40 disabled:opacity-60"
      >
        Add node endpoint
      </button>
      <div className="overflow-hidden rounded-none border border-border-weak">
        <table className="min-w-full border-t-2 border-border-weak text-sm">
          <thead className="bg-bg-panel text-text-muted">
            <tr>
              <th className="px-4 py-3 text-left font-medium">Provider</th>
              <th className="px-4 py-3 text-left font-medium">Chain</th>
              <th className="px-4 py-3 text-left font-medium">Health</th>
              <th className="px-4 py-3 text-left font-medium">Priority</th>
              <th className="px-4 py-3 text-left font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="border-t-2 border-border-weak bg-bg-panel text-text-primary">
            {mutableNodes.map((node, i) => (
              <tr key={node.id} className="    fill-mode-both" style={{ animationDelay: `${i * 30}ms` }}>
                <td className="px-4 py-3">{node.provider_name}</td>
                <td className="px-4 py-3">{node.chain}</td>
                <td className="px-4 py-3">{node.health_status}</td>
                <td className="px-4 py-3">{node.priority}</td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => void handleUpdateHealth(node, "healthy")}
                      className="rounded-none border border-accent-green/40 bg-bg-elevated px-2 py-1 text-[11px] text-teal-50 disabled:opacity-60"
                    >
                      Healthy
                    </button>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => void handleUpdateHealth(node, "degraded")}
                      className="rounded-none border border-border-weak bg-bg-elevated px-2 py-1 text-[11px] text-text-primary disabled:opacity-60"
                    >
                      Degraded
                    </button>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => void handleUpdateHealth(node, "down")}
                      className="rounded-none border border-accent-red/40 bg-bg-elevated px-2 py-1 text-[11px] text-amber-50 disabled:opacity-60"
                    >
                      Down
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default NodeTable;
