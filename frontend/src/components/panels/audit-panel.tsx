"use client";

import { useEffect, useMemo, useState } from "react";
import type { AuditCompleteness, AuditGaps } from "../dashboard-utils";
import { Zone, ZoneBody } from "@/components/ui/zone";
import {
  EmptyState,
  MetricBlock,
  TablePager,
  formatCompact,
  formatPercent,
} from "../dashboard-utils";

export default function AuditPanel({
  auditCompleteness,
  auditGaps,
  onRefresh,
}: {
  auditCompleteness: AuditCompleteness | null;
  auditGaps: AuditGaps | null;
  onRefresh?: () => void;
}) {
  const [searchTerm, setSearchTerm] = useState("");
  const [checksPage, setChecksPage] = useState(1);
  const [missingPage, setMissingPage] = useState(1);
  const [checksPageSize, setChecksPageSize] = useState(5);
  const [missingPageSize, setMissingPageSize] = useState(5);

  const checksTotal = auditCompleteness?.checks.length ?? 0;
  const missingTotal = auditGaps?.missing_actions.length ?? 0;
  const checksTotalPages = Math.max(1, Math.ceil(checksTotal / checksPageSize));
  const missingTotalPages = Math.max(1, Math.ceil(missingTotal / missingPageSize));


  useEffect(() => {
    if (checksPage > checksTotalPages) setChecksPage(Math.max(1, checksTotalPages));
  }, [checksTotalPages, checksPage]);

  useEffect(() => {
    if (missingPage > missingTotalPages) setMissingPage(Math.max(1, missingTotalPages));
  }, [missingTotalPages, missingPage]);

  const checkedChecks = useMemo(() => {
    if (!auditCompleteness?.checks) return [];
    return auditCompleteness.checks.filter((c) =>
      c.action_type.toLowerCase().includes(searchTerm.toLowerCase())
    );
  }, [auditCompleteness, searchTerm]);

  const checkedMissing = useMemo(() => {
    if (!auditGaps?.missing_actions) return [];
    return auditGaps.missing_actions.filter((m) =>
      m.action_type.toLowerCase().includes(searchTerm.toLowerCase()) ||
      m.owner_role.toLowerCase().includes(searchTerm.toLowerCase()) ||
      m.reason.toLowerCase().includes(searchTerm.toLowerCase())
    );
  }, [auditGaps, searchTerm]);

  const pagedChecks = useMemo(() => {
    const startIndex = (checksPage - 1) * checksPageSize;
    return checkedChecks.slice(startIndex, startIndex + checksPageSize);
  }, [checkedChecks, checksPage, checksPageSize]);

  const pagedMissing = useMemo(() => {
    const startIndex = (missingPage - 1) * missingPageSize;
    return checkedMissing.slice(startIndex, startIndex + missingPageSize);
  }, [checkedMissing, missingPage, missingPageSize]);

  return (
    <Zone label="AUDIT">
      <ZoneBody className="flex flex-col gap-[var(--zone-gap)]">
      <div className="grid gap-3 md:grid-cols-4">
        <MetricBlock label="Completeness" value={formatPercent(auditCompleteness?.completeness_pct ?? 0)} helper="Audit coverage" tone="teal" />
        <MetricBlock label="Required" value={formatCompact(auditCompleteness?.required_actions ?? 0)} helper="Required actions" tone="teal" />
        <MetricBlock label="Present" value={formatCompact(auditCompleteness?.present_actions ?? 0)} helper="Captured actions" tone="teal" />
        <MetricBlock label="Missing" value={formatCompact(auditGaps?.missing_count ?? 0)} helper="Outstanding gaps" tone="teal" />
      </div>

      <div className="flex items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <input
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setChecksPage(1);
              setMissingPage(1);
            }}
            placeholder="Search audit checks / missing actions"
            className="h-10 w-full rounded-none border border-hair bg-panel px-3 text-sm text-phosphor outline-none transition focus:border-hair"
          />
        </div>
        {onRefresh && (
          <button
            type="button"
            onClick={() => onRefresh()}
            className="h-10 rounded-none border border-hair bg-elev px-3 text-xs font-medium text-phosphor transition hover:border-hair/80"
          >
            Refresh
          </button>
        )}
      </div>

      <div className="grid min-h-0 flex-1 gap-4 xl:grid-cols-2">
        <div className="flex min-h-0 flex-col gap-3">
          <p className="text-sm font-semibold text-phosphor">Audit checks</p>
          <div className="flex-1 min-h-0 overflow-auto rounded-none border border-hair">
            <table className="min-w-full border-t-2 border-hair text-sm">
              <thead className="bg-panel text-ghost">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">Action</th>
                  <th className="px-4 py-3 text-left font-medium">Count</th>
                  <th className="px-4 py-3 text-left font-medium">Present</th>
                </tr>
              </thead>
              <tbody className="border-t-2 border-hair bg-panel text-phosphor">
                {pagedChecks.length ? pagedChecks.map((check) => (
                  <tr key={check.action_type}>
                    <td className="px-4 py-3">{check.action_type}</td>
                    <td className="px-4 py-3">{check.count}</td>
                    <td className="px-4 py-3">{check.present ? "Yes" : "No"}</td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-center text-sm text-phosphor">No audit checks found.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <TablePager
            page={checksPage}
            totalPages={checksTotalPages}
            onPrev={() => setChecksPage((prev) => Math.max(1, prev - 1))}
            onNext={() => setChecksPage((prev) => Math.min(checksTotalPages, prev + 1))}
            itemCount={checkedChecks.length}
            pageSize={checksPageSize}
            pageSizeOptions={[5, 10, 25]}
            onPageSizeChange={(size) => {
              setChecksPageSize(size);
              setChecksPage(1);
            }}
          />
        </div>

        <div className="flex min-h-0 flex-col gap-3">
          <p className="text-sm font-semibold text-phosphor">Missing actions</p>
          <div className="flex-1 min-h-0 overflow-auto rounded-none border border-hair">
            <table className="min-w-full border-t-2 border-hair text-sm">
              <thead className="bg-panel text-ghost">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">Action</th>
                  <th className="px-4 py-3 text-left font-medium">Owner</th>
                  <th className="px-4 py-3 text-left font-medium">Reason</th>
                </tr>
              </thead>
              <tbody className="border-t-2 border-hair bg-panel text-phosphor">
                {pagedMissing.length ? pagedMissing.map((item) => (
                  <tr key={`${item.action_type}-${item.reason}`}>
                    <td className="px-4 py-3">{item.action_type}</td>
                    <td className="px-4 py-3">{item.owner_role}</td>
                    <td className="px-4 py-3">{item.reason}</td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-center text-sm text-phosphor">No missing actions.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <TablePager
            page={missingPage}
            totalPages={missingTotalPages}
            onPrev={() => setMissingPage((prev) => Math.max(1, prev - 1))}
            onNext={() => setMissingPage((prev) => Math.min(missingTotalPages, prev + 1))}
            itemCount={checkedMissing.length}
            pageSize={missingPageSize}
            pageSizeOptions={[5, 10, 25]}
            onPageSizeChange={(size) => {
              setMissingPageSize(size);
              setMissingPage(1);
            }}
          />
        </div>
      </div>
    </ZoneBody>
    </Zone>
  );
}
