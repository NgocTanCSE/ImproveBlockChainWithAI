"use client";

import { NodeEndpointItem, EmptyState, SeverityPill, formatDateTime } from "../dashboard-utils";

function NodeGrid({ nodes }: { nodes: NodeEndpointItem[] }) {
  if (!nodes.length) {
    return <EmptyState message="No active node endpoints were returned by the backend." />;
  }

  return (
    <div className="grid gap-3 md:grid-cols-2">
      {nodes.map((node, i) => (
        <div key={node.id} className="rounded-none border border-border-weak bg-bg-panel p-4     fill-mode-both" style={{ animationDelay: `${i * 50}ms` }}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-text-primary">{node.provider_name}</p>
              <p className="mt-1 text-xs text-text-muted">{node.chain} · {node.protocol}</p>
            </div>
            <SeverityPill severity={node.health_status.toUpperCase()} />
          </div>
          <div className="mt-3 space-y-2 text-sm text-text-secondary">
            <p>Endpoint: {node.endpoint_url}</p>
            <p>Priority: {node.priority}</p>
            <p>Checked: {formatDateTime(node.last_checked_at)}</p>
            {node.last_error ? <p className="rounded bg-bg-elevated px-2 py-1 text-amber-50">Error: {node.last_error}</p> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

export default NodeGrid;
