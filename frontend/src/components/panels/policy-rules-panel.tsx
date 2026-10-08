"use client";

import { authFetch } from "@/lib/auth-fetch";
import { cn } from "@/lib/utils";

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

type PolicyRuleItem = {
  id: string;
  rule_name: string;
  description: string | null;
  min_risk_score: number;
  block_blacklisted: boolean;
  block_suspended: boolean;
  notify_on_block: boolean;
  priority: number;
  is_active: boolean;
  created_at: string | null;
  updated_at: string | null;
};

type ReportingSummary = {
  kpis: {
    blocked_total: number;
    policy_rules_active: number;
    notifications_sent: number;
    audit_events: number;
  };
};

function formatCompact(value: number): string {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

function MetricBlock({
  label,
  value,
  helper,
  tone,
}: {
  label: string;
  value: string;
  helper: string;
  tone?: string;
}) {
  return (
    <div className="rounded-xl border border-[#404040] bg-[#202020] p-4 shadow-sm">
      <p className="text-[11px] font-medium text-[#A3A3A3] tracking-wide">{label}</p>
      <p className="mt-2 text-2xl font-bold font-mono text-white tracking-tight">{value}</p>
      <p className="mt-1.5 text-xs text-[#737373]">{helper}</p>
    </div>
  );
}

function TablePager({
  page,
  totalPages,
  onPrev,
  onNext,
  itemCount,
  pageSize,
  pageSizeOptions,
  onPageSizeChange,
}: {
  page: number;
  totalPages: number;
  onPrev: () => void;
  onNext: () => void;
  itemCount: number;
  pageSize: number;
  pageSizeOptions?: number[];
  onPageSizeChange?: (size: number) => void;
}) {
  const start = itemCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(itemCount, page * pageSize);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-none border border-border-weak bg-bg-elevated px-3 py-2 text-xs text-text-muted">
      <span>
        Showing {start}-{end} of {itemCount}
      </span>
      <div className="flex items-center gap-2">
        {pageSizeOptions && onPageSizeChange ? (
          <select
            value={pageSize}
            onChange={(event) => onPageSizeChange(Number(event.target.value))}
            className="rounded-none border border-border-weak bg-bg-panel px-2 py-1 text-xs text-text-secondary outline-none"
          >
            {pageSizeOptions.map((size) => (
              <option key={size} value={size}>
                {size}/page
              </option>
            ))}
          </select>
        ) : null}
        <button
          type="button"
          onClick={onPrev}
          disabled={page <= 1}
          className="rounded-none border border-border-weak px-2 py-1 text-text-secondary disabled:cursor-not-allowed disabled:opacity-50 hover:border-border-weak"
        >
          Prev
        </button>
        <span>
          Page {page}/{totalPages}
        </span>
        <button
          type="button"
          onClick={onNext}
          disabled={page >= totalPages}
          className="rounded-none border border-border-weak px-2 py-1 text-text-secondary disabled:cursor-not-allowed disabled:opacity-50 hover:border-border-weak"
        >
          Next
        </button>
      </div>
    </div>
  );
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

  // New Modal State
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
      const response = await authFetch(`/api/ops/compliance/policy-evaluate`, {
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
    const response = await authFetch("/api/ops/compliance/policy-rules");
    if (!response.ok) throw new Error("Failed to reload policies");
    const payload = await response.json();
    const data = payload?.data ?? payload;
    setMutablePolicies(data.items || []);
  }

  async function handleCreatePolicySubmit() {
    if (!newPolicy.rule_name.trim()) {
      notify("Rule name is required", "error");
      return;
    }

    setIsMutating(true);
    try {
      const response = await authFetch("/api/ops/compliance/policy-rules", {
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
      const response = await authFetch(`/api/ops/compliance/policy-rules/${encodeURIComponent(policy.id)}`, {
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
    const confirmed = window.confirm(`Xoa policy \"${policy.rule_name}\"?`);
    if (!confirmed) return;

    setIsMutating(true);
    try {
      const response = await authFetch(`/api/ops/compliance/policy-rules/${encodeURIComponent(policy.id)}`, {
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

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-4">
        <MetricBlock
          label="Active rules"
          value={formatCompact(reportingSummary?.kpis?.policy_rules_active ?? mutablePolicies.filter((item) => item.is_active).length)}
          helper="Enforcement surface"
          tone="neutral"
        />
        <MetricBlock
          label="Blocked transfers"
          value={formatCompact(reportingSummary?.kpis?.blocked_total ?? 0)}
          helper="30-day count"
          tone="neutral"
        />
        <MetricBlock
          label="Notifications sent"
          value={formatCompact(reportingSummary?.kpis?.notifications_sent ?? 0)}
          helper="Delivery trail"
          tone="neutral"
        />
        <MetricBlock
          label="Audit events"
          value={formatCompact(reportingSummary?.kpis?.audit_events ?? 0)}
          helper="Evidence trail"
          tone="neutral"
        />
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
            className="h-9 w-full rounded-md border border-[#404040] bg-[#171717] px-3 text-xs text-white placeholder:text-[#737373] outline-none transition focus:border-[#737373]"
          />
        </div>
        <select
          value={activeFilter}
          onChange={(event) => {
            setActiveFilter(event.target.value);
            setPage(1);
          }}
          className="h-9 rounded-md border border-[#404040] bg-[#171717] px-3 text-xs text-white outline-none"
        >
          <option value="all">All policies</option>
          <option value="active">Active only</option>
          <option value="inactive">Inactive only</option>
        </select>
      </div>

      <div className="overflow-hidden rounded-xl border border-[#404040] bg-[#202020]">
        <table className="min-w-full text-sm">
          <thead className="bg-[#171717] text-[#A3A3A3] border-b border-[#404040]">
            <tr>
              <th className="px-4 py-3 text-left font-medium text-xs">
                <button type="button" onClick={() => onSort("rule")} className="hover:text-white">
                  Rule
                </button>
              </th>
              <th className="px-4 py-3 text-left font-medium text-xs">
                <button type="button" onClick={() => onSort("threshold")} className="hover:text-white">
                  Threshold
                </button>
              </th>
              <th className="px-4 py-3 text-left font-medium text-xs">
                <button type="button" onClick={() => onSort("priority")} className="hover:text-white">
                  Priority
                </button>
              </th>
              <th className="px-4 py-3 text-left font-medium text-xs">
                <button type="button" onClick={() => onSort("active")} className="hover:text-white">
                  Active
                </button>
              </th>
              <th className="px-4 py-3 text-left font-medium text-xs">Actions</th>
              <th className="px-4 py-3 text-left font-medium text-xs">Detail</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#404040] bg-[#202020] text-white">
            {pagedPolicies.map((policy) => (
              <tr key={policy.id} className="hover:bg-[#262626] transition-colors">
                <td className="px-4 py-3 font-mono text-xs">{policy.rule_name}</td>
                <td className="px-4 py-3 font-mono text-xs text-[#A3A3A3]">{policy.min_risk_score}</td>
                <td className="px-4 py-3 font-mono text-xs text-[#A3A3A3]">P{policy.priority}</td>
                <td className="px-4 py-3">
                  <span
                    className={cn(
                      "px-2 py-0.5 rounded-full text-[9px] font-mono uppercase tracking-wider shrink-0 font-medium",
                      policy.is_active
                        ? "bg-emerald-950/30 text-emerald-400/80 border border-emerald-800/40"
                        : "bg-white/[0.06] text-[#A3A3A3] border border-[#404040]"
                    )}
                  >
                    {policy.is_active ? "ACTIVE" : "STANDBY"}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={isMutating}
                      onClick={() => void handleTogglePolicy(policy)}
                      className="rounded-md border border-[#404040] bg-[#262626] hover:bg-[#303030] text-[#A3A3A3] hover:text-white px-2 py-1 text-[11px] font-mono transition-colors disabled:opacity-60"
                    >
                      {policy.is_active ? "Disable" : "Enable"}
                    </button>
                    <button
                      type="button"
                      disabled={isMutating}
                      onClick={() => void handleDeletePolicy(policy)}
                      className="rounded-md border border-[#404040] bg-[#262626] hover:bg-[#303030] text-[#737373] hover:text-rose-400 px-2 py-1 text-[11px] font-mono transition-colors disabled:opacity-60"
                    >
                      Delete
                    </button>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <Link
                    href={`/insights/policy/${encodeURIComponent(policy.id)}${contextQuery}`}
                    className="inline-flex items-center gap-1 text-xs text-[#A3A3A3] hover:text-white transition-colors"
                  >
                    Policy
                  </Link>
                </td>
              </tr>
            ))}
            {pagedPolicies.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-sm text-text-primary">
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
