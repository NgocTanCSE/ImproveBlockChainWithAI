"use client";

import { useState, useEffect } from "react";
import { unwrapPayload } from "../dashboard-utils";
import { useToast } from "@/lib/toast-context";
import { authFetch } from "@/lib/auth-fetch";

function ApiAccessPanel() {
  const [keys, setKeys] = useState<any[]>([]);
  const [orgs, setOrgs] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showGenerateModal, setShowGenerateModal] = useState(false);
  const [selectedOrgId, setSelectedOrgId] = useState("");
  const { notify } = useToast();

  const fetchKeysAndOrgs = async () => {
    setIsLoading(true);
    try {
      const keysResponse = await authFetch("/api/ops/system/api-keys");
      const orgsResponse = await authFetch("/api/ops/system/organizations");
      if (keysResponse.ok && orgsResponse.ok) {
        const keysPayload = await keysResponse.json();
        const orgsPayload = await orgsResponse.json();
        const keysData = unwrapPayload<{ items: any[] }>(keysPayload);
        const orgsData = unwrapPayload<{ items: any[] }>(orgsPayload);
        setKeys(keysData.items || []);
        setOrgs(orgsData.items || []);
      }
    } catch (err: any) {
      console.error(err);
      notify("Không thể tải dữ liệu API keys", "error");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchKeysAndOrgs();
  }, []);

  const handleGenerateKey = async () => {
    if (!selectedOrgId) {
      notify("Please select an organization", "error");
      return;
    }

    try {
      const response = await authFetch(`/api/ops/system/api-keys?org_id=${encodeURIComponent(selectedOrgId)}`, {
        method: "POST",
      });
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to generate API key");
      }
      notify("API key generated successfully!", "success");
      setShowGenerateModal(false);
      fetchKeysAndOrgs();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  const handleRevokeKey = async (orgId: string) => {
    if (!window.confirm("Are you sure you want to revoke this API key? This action is permanent!")) return;

    try {
      const response = await authFetch(`/api/ops/system/api-keys/${encodeURIComponent(orgId)}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to revoke API key");
      }
      notify("API Key revoked successfully!", "success");
      fetchKeysAndOrgs();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-none border border-border-weak bg-bg-elevated p-6">
          <h3 className="text-lg font-semibold text-text-primary mb-2">Active API Keys</h3>
          <p className="text-sm text-text-muted mb-6">Provisioned keys for programmatic access to the risk engine.</p>
          <div className="space-y-4">
            {isLoading ? (
              <div className="animate-pulse h-24 bg-bg-elevated/15 rounded-none"></div>
            ) : keys.map((k) => (
              <div key={k.id} className="flex items-center justify-between p-4 rounded-none bg-bg-elevated border border-border-weak">
                <div>
                  <div className="text-sm font-medium text-text-primary">{k.name}</div>
                  <div className="text-xs text-text-primary font-mono mt-1">{k.key}</div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] uppercase font-bold text-text-muted">Created {k.created}</div>
                  <button
                    onClick={() => handleRevokeKey(k.id)}
                    className="text-accent-red hover:text-accent-red text-xs mt-1"
                  >
                    Revoke
                  </button>
                </div>
              </div>
            ))}

            {showGenerateModal ? (
              <div className="flex gap-2 p-3 bg-bg-panel rounded-none border border-border-weak">
                <select
                  value={selectedOrgId}
                  onChange={(e) => setSelectedOrgId(e.target.value)}
                  className="flex-1 bg-bg-panel border border-border-weak rounded-none px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-1 focus:ring-teal-500"
                >
                  <option value="">Select Organization...</option>
                  {orgs.map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name}
                    </option>
                  ))}
                </select>
                <button
                  onClick={handleGenerateKey}
                  className="rounded-none bg-accent-green px-3 py-2 text-sm font-semibold text-text-primary  transition-colors"
                >
                  Confirm
                </button>
                <button
                  onClick={() => setShowGenerateModal(false)}
                  className="rounded-none bg-bg-elevated px-3 py-2 text-sm font-semibold text-text-secondary hover:bg-bg-elevated transition-colors border border-border-weak"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                onClick={() => setShowGenerateModal(true)}
                className="w-full py-3 rounded-none border border-dashed border-border-weak text-text-muted hover:border-border-weak hover:text-text-secondary transition-all text-sm font-medium"
              >
                + Generate New API Key
              </button>
            )}
          </div>
        </div>
        <div className="rounded-none border border-border-weak bg-bg-elevated p-6">
          <h3 className="text-lg font-semibold text-text-primary mb-2">Webhook Connectivity</h3>
          <p className="text-sm text-text-muted mb-6">Real-time alert delivery status for your organization endpoints.</p>
          <div className="p-4 rounded-none bg-bg-elevated border border-accent-red/15 mb-4">
             <div className="flex gap-3">
               <div className="mt-1 h-2 w-2 rounded-none bg-accent-red animate-pulse" />
               <div>
                 <div className="text-sm font-medium text-amber-200">Webhook Degraded</div>
                 <p className="text-xs text-amber-200/25 mt-1">GBV production endpoint returned 503 (6 consecutive failures).</p>
               </div>
             </div>
          </div>
          <button className="w-full py-3 rounded-none bg-bg-elevated text-text-primary hover:bg-bg-elevated transition-all text-sm font-medium">
            Configure Webhook URL
          </button>
        </div>
      </div>
    </div>
  );
}

export default ApiAccessPanel;
