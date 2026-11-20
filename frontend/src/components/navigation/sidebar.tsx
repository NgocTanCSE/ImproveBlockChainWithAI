"use client";

import type { ComponentType } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import {
  FEATURE_GROUP_ORDER, FEATURE_GROUP_LABELS, FEATURE_ICONS, FEATURES, isExternalRoute,
} from "@/lib/features";
import { ChevronLeft, ChevronRight, Layers } from "lucide-react";

export interface SidebarProps {
  activeFeature: number;
  onSelectFeature: (id: number) => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  alertCount?: number;
  caseCount?: number;
  notificationCount?: number;
}

export default function Sidebar({
  activeFeature,
  onSelectFeature,
  isCollapsed,
  onToggleCollapse,
  alertCount,
  caseCount,
  notificationCount,
}: SidebarProps) {
  return (
    <aside
      className="z-20 flex h-full shrink-0 flex-col border-r border-frame bg-panel transition-all duration-200"
      style={{ width: isCollapsed ? "var(--sidebar-collapsed)" : "var(--sidebar-w)" }}
    >
      {/* Brand */}
      <div
        className={cn(
          "flex items-center border-b border-frame",
          isCollapsed ? "h-16 justify-center px-2" : "h-16 justify-between gap-2 px-3",
        )}
      >
        {!isCollapsed && (
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center border border-frame bg-elev text-phosphor">
              <Layers className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="truncate font-sans text-[15px] font-semibold leading-none tracking-[-0.02em] text-phosphor">
                Sentinel
              </p>
              <p className="mt-1 truncate text-[11.5px] leading-none text-ghost">Risk operations</p>
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={onToggleCollapse}
          className="flex h-7 w-7 shrink-0 items-center justify-center border border-frame bg-elev text-dim transition-colors hover:text-phosphor"
          title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {isCollapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* Navigation */}
      <nav className="min-h-0 flex-1 overflow-y-auto px-2.5 py-4">
        {FEATURE_GROUP_ORDER.map((group) => {
          const groupFeatures = FEATURES.filter((f) => f.group === group && !isExternalRoute(f) && f.id !== 19);
          if (groupFeatures.length === 0) return null;
          return (
            <div key={group} className="mb-6 last:mb-0">
              {!isCollapsed && (
                <p className="mb-2 px-2 text-[12px] font-medium tracking-[0.01em] text-ghost">
                  {FEATURE_GROUP_LABELS[group]}
                </p>
              )}
              <div className="space-y-1">
                {groupFeatures.map((feature) => {
                  const isActive = feature.id === activeFeature;
                  const count =
                    feature.id === 4 ? alertCount : feature.id === 5 ? caseCount : feature.id === 6 ? notificationCount : undefined;
                  const tone = feature.id === 4 || feature.id === 5 ? "hazard" : "neutral";
                  const external = isExternalRoute(feature);
                  const Icon = FEATURE_ICONS[feature.icon] ?? Layers;

                  const item = (
                    <SidebarButton
                      isActive={isActive}
                      isCollapsed={isCollapsed}
                      count={count}
                      tone={tone}
                      label={feature.label}
                      Icon={Icon}
                    />
                  );

                  return (
                    <div key={feature.id}>
                      {external ? (
                        <Link href={feature.href || "/reporting/dashboard"} className="block" title={feature.label}>
                          {item}
                        </Link>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSelectFeature(feature.id)}
                          className="w-full"
                          title={isCollapsed ? feature.label : undefined}
                        >
                          {item}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Footer */}
      <div className="border-t border-frame px-3 py-2.5">
        <p className={cn("text-[11.5px] text-ghost", isCollapsed && "text-center")}>
          {isCollapsed ? "v3.0" : "Sentinel v3.0"}
        </p>
      </div>
    </aside>
  );
}

function SidebarButton({
  isActive,
  isCollapsed,
  count,
  tone = "neutral",
  label,
  Icon,
}: {
  isActive: boolean;
  isCollapsed: boolean;
  count?: number;
  tone?: "hazard" | "neutral";
  label: string;
  Icon: ComponentType<{ className?: string }>;
}) {
  return (
    <span
      className={cn(
        "flex items-center gap-3 border-l-2 text-[13.5px] transition-colors",
        isCollapsed ? "h-11 w-full justify-center px-0" : "h-10 px-3",
        isActive
          ? "border-hazard bg-elev text-phosphor"
          : "border-transparent text-dim hover:bg-elev/40 hover:text-phosphor",
      )}
    >
      <Icon className={cn("shrink-0", isCollapsed ? "h-[18px] w-[18px]" : "h-4 w-4")} />
      {!isCollapsed && (
        <span className="min-w-0 flex-1 truncate">{label}</span>
      )}
      {!isCollapsed && count != null && count > 0 && (
        <span
          className={cn(
            "shrink-0 border px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-none",
            tone === "hazard"
              ? "border-hazard-hair bg-hazard-glass text-hazard"
              : "border-frame bg-panel text-dim",
          )}
        >
          {count > 99 ? "99+" : count}
        </span>
      )}
    </span>
  );
}
