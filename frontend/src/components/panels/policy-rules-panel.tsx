"use client";

import { fetchAPI } from "@/lib/api";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useToast } from "@/lib/toast-context";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { PolicyRuleItem, ReportingSummary } from "../dashboard-utils";
import {
  EmptyState,
  MetricBlock,
  TablePager,
  formatCompact,
  formatPercent,
} from "../dashboard-utils";

function formatEth(value: number): string {
  return `${value.toFixed(2)} ETH`;
}

export default function PolicyRulesPanel({
  policies,
  reportingSummary,
  contextQuery,
}: {
  policies: PolicyRuleItem[];
  reportingSummary: ReportingSummary | null;
  contextQuery: string;
}) {
  const { notify } = useToast();
  const [mutablePolicies, setMutablePolicies] = useState(policies);
  const [isMutating, setIsMutating] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [activeFilter, setActiveFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"rule" | "priority" | "threshold" | "active">("priority");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(8);
  const pageSizeOptions = [8, 20, 50];


  const [isModalOpen, setIsModalOpen] = useState(false);
  const [newPolicy, setNewPolicy] = useState({
    rule_name: "",
    description: "",
    min_risk_score: 80,
    priority: 100
  });

  useEffect(() => {
    setMutablePolicies(policies);
  }, [policies]);

  const filteredPolicies = useMemo(() => {
    return mutablePolicies.filter((policy) => {
      const matchesActive = activeFilter === "all" || (activeFilter === "active" ? policy.is_active : !policy.is_active);
      const keyword = searchTerm.trim().toLowerCase();
      const matchesKeyword =
        keyword.length === 0 ||
        policy.rule_name.toLowerCase().includes(keyword) ||
        (policy.description || "").toLowerCase().includes(keyword);
      return matchesActive && matchesKeyword;
    });
  }, [activeFilter, mutablePolicies, searchTerm]);

  async function handleEvaluate(policyId: string) {
    try {
      setIsMutating(true);
      const response = await fetchAPI(`/api/ops/compliance/policy-evaluate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ policy_id: policyId }),
      });
      if (!response.ok) throw new Error("Evaluation failed");
      notify(`Policy ${policyId} evaluation triggered.`, "success");
    } catch (err) {
      notify("Failed to trigger evaluation", "error");
    } finally {
      setIsMutating(false);
    }
  }

  const sortedPolicies = useMemo(() => {
    const sorted = [...filteredPolicies].sort((left, right) => {
      const multiplier = sortDir === "asc" ? 1 : -1;
      if (sortBy === "rule") return left.rule_name.localeCompare(right.rule_name) * multiplier;
      if (sortBy === "priority") return (left.priority - right.priority) * multiplier;
      if (sortBy === "threshold") return (left.min_risk_score - right.min_risk_score) * multiplier;
      return (Number(left.is_active) - Number(right.is_active)) * multiplier;
    });
    return sorted;
  }, [filteredPolicies, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedPolicies.length / pageSize));
  const pagedPolicies = useMemo(() => {
    const startIndex = (page - 1) * pageSize;
    return sortedPolicies.slice(startIndex, startIndex + pageSize);
  }, [page, sortedPolicies, pageSize]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  function onSort(column: "rule" | "priority" | "threshold" | "active") {
    if (sortBy === column) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
      return;
    }
    setSortBy(column);
    setSortDir(column === "rule" ? "asc" : "desc");
  }

  async function reloadPolicies() {
    const response = await fetchAPI("/api/ops/compliance/policy-rules");
    if (!response.ok) throw new Error("Failed to reload policies");
    const payload = await response.json();
    const data = payload?.data ?? payload;
    setMutablePolicies(data.items || []);
    notify("Policies refreshed", "info");
  }

  async function handleCreatePolicySubmit() {
    if (!newPolicy.rule_name.trim()) {
      notify("Rule name is required", "error");
      return;
    }

    setIsMutating(true);
    try {
      const response = await fetchAPI("/api/ops/compliance/policy-rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rule_name: newPolicy.rule_name.trim(),
          description: newPolicy.description.trim() || null,
          min_risk_score: newPolicy.min_risk_score,
          priority: newPolicy.priority,
          is_active: true,
          block_blacklisted: true,
          block_suspended: true,
          notify_on_block: true,
        }),
      });
      if (!response.ok) {
        const message = await response.text();
        throw new Error(message || "Failed to create policy");
      }
      await reloadPolicies();
      notify("Policy created", "success");
      setIsModalOpen(false);
      setNewPolicy({ rule_name: "", description: "", min_risk_score: 80, priority: 100 });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to create policy";
      notify(message, "error");
    } finally {
      setIsMutating(false);
    }
  }

  async function handleTogglePolicy(policy: PolicyRuleItem) {
    setIsMutating(true);
    try {
      const response = await fetchAPI(`/api/ops/compliance/policy-rules/${encodeURIComponent(policy.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: !policy.is_active }),
      });
      if (!response.ok) {
        const message = await response.text();
        throw new Error(message || "Failed to update policy");
      }

      setMutablePolicies((previous) =>
        previous.map((item) =>
          item.id === policy.id
            ? { ...item, is_active: !item.is_active, updated_at: new Date().toISOString() }
            : item
        )
      );
      notify(`Policy ${policy.rule_name} ${policy.is_active ? "disabled" : "enabled"}`, "success");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to update policy";
      notify(message, "error");
    } finally {
      setIsMutating(false);
    }
  }

  async function handleDeletePolicy(policy: PolicyRuleItem) {
    const confirmed = window.confirm(`Xoa policy "${policy.rule_name}"?`);
    if (!confirmed) return;

    setIsMutating(true);
    try {
      const response = await fetchAPI(`/api/ops/compliance/policy-rules/${encodeURIComponent(policy.id)}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const message = await response.text();
        throw new Error(message || "Failed to delete policy");
      }

      setMutablePolicies((previous) => previous.filter((item) => item.id !== policy.id));
      notify(`Policy ${policy.rule_name} deleted`, "success");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to delete policy";
      notify(message, "error");
    } finally {
      setIsMutating(false);
    }
  }

  const inactivePolicies = policies.filter((item) => !item.is_active).length;
  const avgThreshold = policies.length > 0 ? policies.reduce((sum, item) => sum + item.min_risk_score, 0) / Math.max(1, policies.length) + 0 : 0;
  const rulesWithNotify = policies.filter((item) => item.notify_on_block).length;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-4">
        <MetricBlock label="Active rules" value={formatCompact(reportingSummary?.kpis?.policy_rules_active ?? mutablePolicies.filter((item) => item.is_active).length)} helper="Enforcement surface" tone="amber" />
        <MetricBlock label="Total policies" value={formatCompact(policies.length)} helper="All policy records" tone="teal" />
        <MetricBlock label="Avg threshold" value={`${avgThreshold.toFixed(1)}`} helper="Risk floor" tone="slate" />
        <MetricBlock label="Blocked total" value={formatCompact(reportingSummary?.kpis?.blocked_total ?? 0)} helper="30-day impact" tone="rose" />
      </div>
      <div className="grid gap-3 md:grid-cols-4">
        <MetricBlock label="Notifications sent" value={formatCompact(reportingSummary?.kpis?.notifications_sent ?? 0)} helper="Delivery trail" tone="violet" />
        <MetricBlock label="Audit events" value={formatCompact(reportingSummary?.kpis?.audit_events ?? 0)} helper="Evidence trail" tone="emerald" />
        <MetricBlock label="Notify-on-block" value={formatCompact(rulesWithNotify)} helper="Governance enabled" tone="teal" />
        <MetricBlock label="Inactive" value={formatCompact(inactivePolicies)} helper="Needs review" tone="amber" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
          <button
            type="button"
            onClick={() => setIsModalOpen(true)}
            className="inline-flex h-10 items-center gap-2 rounded-none border border-border-weak bg-bg-elevated px-4 text-sm font-medium text-text-primary transition hover:border-border-weak/25"
          >
            Add policy
          </button>
          <DialogContent className="border-border-weak bg-bg-panel text-text-primary  sm:max-w-[480px]">
            <DialogHeader>
              <DialogTitle className="text-xl font-semibold">Create New Policy Rule</DialogTitle>
              <DialogDescription className="text-text-muted">
                Define a new guardrail for automated transaction enforcement.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-5 py-4">
              <div className="grid gap-2">
                <Label htmlFor="rule_name" className="text-xs uppercase tracking-wider text-text-primary">Rule Name</Label>
                <Input
                  id="rule_name"
                  placeholder="e.g. Block High Velocity Wallet"
                  value={newPolicy.rule_name}
                  onChange={(e) => setNewPolicy({ ...newPolicy, rule_name: e.target.value })}
                  className="border-border-weak bg-bg-elevated"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="description" className="text-xs uppercase tracking-wider text-text-primary">Description (Optional)</Label>
                <Input
                  id="description"
                  placeholder="Detailed rationale for this rule"
                  value={newPolicy.description}
                  onChange={(e) => setNewPolicy({ ...newPolicy, description: e.target.value })}
                  className="border-border-weak bg-bg-elevated"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="min_risk" className="text-xs uppercase tracking-wider text-text-primary">Min Risk Score (0-100)</Label>
                  <Input
                    id="min_risk"
                    type="number"
                    min="0"
                    max="100"
                    value={newPolicy.min_risk_score}
                    onChange={(e) => setNewPolicy({ ...newPolicy, min_risk_score: Number(e.target.value) })}
                    className="border-border-weak bg-bg-elevated"
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="priority" className="text-xs uppercase tracking-wider text-text-primary">Priority</Label>
                  <Input
                    id="priority"
                    type="number"
                    value={newPolicy.priority}
                    onChange={(e) => setNewPolicy({ ...newPolicy, priority: Number(e.target.value) })}
                    className="border-border-weak bg-bg-elevated"
                  />
                </div>
              </div>
            </div>
            <DialogFooter className="mt-2">
              <Button
                variant="outline"
                onClick={() => setIsModalOpen(false)}
                className="border-border-weak bg-transparent text-text-secondary hover:bg-bg-elevated"
              >
                Cancel
              </Button>
              <Button
                disabled={isMutating}
                onClick={() => void handleCreatePolicySubmit()}
                className="bg-bg-primary text-bg-primary hover:bg-bg-primary"
              >
                {isMutating ? "Creating..." : "Create Policy"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <div className="relative min-w-[220px] flex-1">
          <input
            value={searchTerm}
            onChange={(event) => {
              setSearchTerm(event.target.value);
              setPage(1);
            }}
            placeholder="Search rule name or description"
            className="h-10 w-full rounded-none border border-border-weak bg-bg-panel px-3 text-sm text-text-primary outline-none transition focus:border-border-weak"
          />
        </div>
        <select
          value={activeFilter}
          onChange={(event) => {
            setActiveFilter(event.target.value);
            setPage(1);
          }}
          className="h-10 rounded-none border border-border-weak bg-bg-panel px-3 text-sm text-text-primary outline-none"
        >
          <option value="all">All policies</option>
          <option value="active">Active only</option>
          <option value="inactive">Inactive only</option>
        </select>
        <button
          type="button"
          onClick={() => void reloadPolicies()}
          className="inline-flex h-10 items-center gap-2 rounded-none border border-border-weak bg-bg-elevated px-3 text-xs font-medium text-text-primary transition hover:border-border-weak/80"
        >
          Refresh
        </button>
      </div>

      <div className="overflow-hidden rounded-none border border-border-weak">
        <table className="min-w-full border-t-2 border-border-weak text-sm">
          <thead className="bg-bg-panel text-text-muted">
            <tr>
              <th className="px-4 py-3 text-left font-medium">
                <button type="button" onClick={() => onSort("rule")} className="hover:text-text-primary">
                  Rule
                </button>
              </th>
              <th className="px-4 py-3 text-left font-medium">
                <button type="button" onClick={() => onSort("threshold")} className="hover:text-text-primary">
                  Threshold
                </button>
              </th>
              <th className="px-4 py-3 text-left font-medium">
                <button type="button" onClick={() => onSort("priority")} className="hover:text-text-primary">
                  Priority
                </button>
              </th>
                              <th className="px-4 py-3 text-left font-medium">Notify</th>
              <th className="px-4 py-3 text-left font-medium">Active</th>
              <th className="px-4 py-3 text-left font-medium">Actions</th>
              <th className="px-4 py-3 text-left font-medium">Detail</th>
            </tr>
          </thead>
          <tbody className="border-t-2 border-border-weak bg-bg-panel text-text-primary">
            {pagedPolicies.map((policy) => (
              <tr key={policy.id}>
                <td className="px-4 py-3">{policy.rule_name}</td>
                <td className="px-4 py-3">{policy.min_risk_score}</td>
                <td className="px-4 py-3">{policy.priority}</td>
                <td className="px-4 py-3">{policy.notify_on_block ? "Yes" : "No"}</td>
                <td className="px-4 py-3">{policy.is_active ? "Yes" : "No"}</td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      disabled={isMutating}
                      onClick={() => void handleTogglePolicy(policy)}
                      className="rounded-none border border-border-weak bg-bg-elevated px-2 py-1 text-[11px] text-text-primary disabled:opacity-60"
                    >
                      {policy.is_active ? "Disable" : "Enable"}
                    </button>
                    <button
                      type="button"
                      disabled={isMutating}
                      onClick={() => void handleDeletePolicy(policy)}
                      className="rounded-none border border-border-weak bg-bg-elevated px-2 py-1 text-[11px] text-text-primary disabled:opacity-60"
                    >
                      Delete
                    </button>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <Link
                    href={`/insights/policy/${encodeURIComponent(policy.id)}${contextQuery}`}
                    className="inline-flex items-center gap-1 text-text-secondary hover:text-text-primary"
                  >
                    Policy
                    </Link>
                </td>
              </tr>
            ))}
            {pagedPolicies.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-sm text-text-primary">
                  No policies match current filters.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <TablePager
        page={page}
        totalPages={totalPages}
        onPrev={() => setPage((prev) => Math.max(1, prev - 1))}
        onNext={() => setPage((prev) => Math.min(totalPages, prev + 1))}
        itemCount={sortedPolicies.length}
        pageSize={pageSize}
        pageSizeOptions={pageSizeOptions}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPage(1);
        }}
      />
    </div>
  );
}
