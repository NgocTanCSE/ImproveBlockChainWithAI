"use client";

import { cn } from "@/lib/utils";
import Link from "next/link";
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
      className="shrink-0 border-r border-frame bg-panel flex flex-col transition-all duration-200 z-20"
      style={{ width: isCollapsed ? "var(--sidebar-collapsed)" : "var(--sidebar-w)" }}
    >
      {/* Brand bar */}
      <div className={cn("flex items-center justify-between gap-2 px-2 border-b border-frame", isCollapsed ? "h-[56px] justify-center" : "h-[52px]")}>
        {!isCollapsed && (
          <div>
            <p className="font-mono text-[0.575rem] uppercase tracking-[0.18em] text-ghost">Operator Console</p>
            <h2 className="font-mono font-black text-[0.85rem] tracking-[-0.02em] text-phosphor">SENTINEL</h2>
          </div>
        )}
        <button
          type="button"
          onClick={onToggleCollapse}
          className={cn(
            "flex items-center justify-center border border-frame bg-elev transition-colors text-dim hover:text-phosphor",
            isCollapsed ? "h-7 w-7 text-[0.7rem]" : "h-6 w-6 text-[0.6rem]"
          )}
          title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {isCollapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronLeft className="h-3 w-3" />}
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 min-h-0 overflow-y-auto py-2">
        {FEATURE_GROUP_ORDER.map((group) => {
          const groupFeatures = FEATURES.filter((f) => f.group === group && !isExternalRoute(f) && f.id !== 19);
          if (groupFeatures.length === 0) return null;
          return (
            <div key={group} className="mb-3">
              {!isCollapsed && (
                <span className="font-mono text-[0.55rem] font-bold uppercase tracking-[0.12em] text-ghost px-2 mb-1.5 inline-block">
                  [{FEATURE_GROUP_LABELS[group]}]
                </span>
              )}
              <div className="space-y-0.5">
                {groupFeatures.map((feature) => {
                  const isActive = feature.id === activeFeature;
                  const count = feature.id === 4 ? alertCount : feature.id === 5 ? caseCount : feature.id === 6 ? notificationCount : undefined;
                  const external = isExternalRoute(feature);
                  const Icon = FEATURE_ICONS[feature.icon] ?? Layers;

                  const item = (
                    <SidebarButton
                      isActive={isActive}
                      isCollapsed={isCollapsed}
                      count={count}
                      label={feature.label}
                      Icon={Icon}
                    />
                  );

                  return (
                    <div key={feature.id} className="px-2">
                      {external ? (
                        <Link href={feature.href || "/reporting/dashboard"} className="block">
                          {item}
                        </Link>
                      ) : (
                        <button type="button" onClick={() => onSelectFeature(feature.id)} className="w-full">{item}</button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Revision footer */}
      <div className="border-t border-frame px-2 py-1.5">
        <p className={cn("font-mono text-[0.55rem] uppercase tracking-[0.1em] text-ghost", isCollapsed && "text-center")}>
          {isCollapsed ? "REV 3.0" : "REV 3.0 // AIR-GAPPED"}
        </p>
      </div>
    </aside>
  );
}

function SidebarButton({ isActive, isCollapsed, count, label, Icon }: { isActive: boolean; isCollapsed: boolean; count?: number; label: string; Icon: React.ComponentType<{ className?: string }> }) {
  return (
    <div
      className={cn(
        "flex items-center gap-2.5 font-mono text-[0.725rem] transition-all border border-transparent rounded-none",
        isCollapsed ? "h-10 w-10 justify-center px-0" : "h-9 px-0",
        isActive
          ? "bg-hazard-glass text-hazard border-hazard-hair"
          : "text-dim hover:text-phosphor hover:bg-elev/40"
      )}
    >
      <span
        className={cn(
          "flex items-center justify-center rounded-none transition-colors",
          isCollapsed ? "h-10 w-10 border border-frame" : "h-7 w-7 border border-frame bg-elev text-dim"
        )}
      >
        <Icon className={cn(isCollapsed ? "h-4 w-4" : "h-3.5 w-3.5")} />
      </span>
      {!isCollapsed && (
        <div className="min-w-0 flex-1 flex items-center justify-between">
          <p className="truncate uppercase tracking-[0.04em]">{label}</p>
          {count != null && count > 0 && (
            <span className="font-mono text-[0.575rem] font-bold text-hazard border border-hazard-hair px-1 leading-none">
              {count > 99 ? "99+" : count}
            </span>
          )}
        </div>
      )}
    </div>
  );
}