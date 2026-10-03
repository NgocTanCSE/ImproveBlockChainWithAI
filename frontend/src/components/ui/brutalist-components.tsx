/**
 * Brutalist UI Components — CRT Terminal Design System
 * Replaces all glass-morphism components with mechanical, data-dense panels.
 */
import { ReactNode } from "react";

// --- BrutalistPanel: Rigid frame with ASCII label ---
interface BrutalistPanelProps {
  label?: string;
  children: ReactNode;
  className?: string;
  border?: "thin" | "thick";
}

export function BrutalistPanel({ label, children, className = "", border = "thick" }: BrutalistPanelProps) {
  const borderClass = border === "thick" ? "border-4" : "border-2";
  return (
    <div
      className={`relative bg-bg-panel ${borderClass} border-border-weak p-4 text-xs font-mono ${className}`}
      data-label={label}
    >
      {label && (
        <div className="absolute -top-[11px] left-3 bg-bg-primary px-2 text-[0.65rem] font-sans font-black uppercase tracking-wider text-text-secondary">
          {label}
        </div>
      )}
      {children}
    </div>
  );
}

// --- StatusBadge ---
interface StatusBadgeProps {
  level: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "SAFE" | string;
  children?: ReactNode;
}

const badgeMap: Record<string, string> = {
  CRITICAL: "badge-critical",
  HIGH: "badge-high",
  MEDIUM: "badge-medium",
  LOW: "badge-low",
  SAFE: "badge-safe",
};

export function StatusBadge({ level, children }: StatusBadgeProps) {
  const cls = badgeMap[level?.toUpperCase()] || "badge badge-neutral";
  return (
    <span className={cls}>
      {children || level}
    </span>
  );
}

// --- RiskDial: CSS-only dial ---
interface RiskDialProps {
  score: number;
  label?: string;
}

export function RiskDial({ score, label }: RiskDialProps) {
  const pct = Math.min(100, Math.max(0, score));
  let color = "#525262";
  if (pct >= 90) color = "#E61919";
  else if (pct >= 80) color = "#FF8833";
  else if (pct >= 50) color = "#4AF626";

  return (
    <div className="risk-dial">
      <div className="score font-mono font-black" style={{ color }}>
        {pct.toFixed(0)}
      </div>
      {label && <div className="label">{label}</div>}
      <svg className="absolute inset-0 w-full h-full" style={{ transform: "rotate(0deg)" }}>
        <circle
          cx="60" cy="60" r="52"
          fill="none" stroke={color} strokeWidth="2"
          strokeDasharray={`${pct} 100`}
          style={{ transform: "rotate(-90deg)", transformOrigin: "center" }}
        />
      </svg>
    </div>
  );
}

// --- AsciiLabel: [ SECTION // META ] brackets ---
interface AsciiLabelProps {
  parts: string[];
  separator?: string;
}

export function AsciiLabel({ parts, separator = " // " }: AsciiLabelProps) {
  return (
    <div className="ascii-label">
      [ {parts.join(separator)} ]
    </div>
  );
}

// --- MetricCard: data point with label ---
interface MetricCardProps {
  label: string;
  value: string | number;
  unit?: string;
  risk?: "critical" | "high" | "medium" | "low";
  size?: "sm" | "md" | "lg";
}

export function MetricCard({ label, value, unit = "", risk, size = "md" }: MetricCardProps) {
  const riskColor = {
    critical: "text-accent-red",
    high: "text-risk-high",
    medium: "text-risk-medium",
    low: "text-risk-low",
  };
  const sizeClass = {
    sm: "text-lg",
    md: "text-2xl",
    lg: "text-4xl",
  };
  const colorClass = risk ? riskColor[risk] : "text-text-primary";
  return (
    <div className="panel p-3">
      <div className="font-sans text-[0.65rem] uppercase tracking-wider text-text-muted mb-1">
        {label}
      </div>
      <div className={`font-mono font-black ${sizeClass[size]} ${colorClass}`}>
        {value} <span className="text-text-muted font-normal text-xs">{unit}</span>
      </div>
    </div>
  );
}

// --- DataTable: generic data table ---
interface DataTableProps {
  columns: { key: string; label: string; align?: "left" | "center" | "right"; render?: (row: any) => ReactNode }[];
  data: any[];
  className?: string;
  emptyMessage?: string;
}

export function DataTable({ columns, data, className = "", emptyMessage = "NO DATA" }: DataTableProps) {
  return (
    <div className={`overflow-x-auto ${className}`}>
      <table className="data-table">
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.key} className={`text-${col.align || "left"}`}>
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="text-center text-text-muted py-8">
                {emptyMessage}
              </td>
            </tr>
          ) : (
            data.map((row, i) => (
              <tr key={row.id || i}>
                {columns.map((col) => (
                  <td key={col.key} className={`text-${col.align || "left"}`}>
                    {col.render ? col.render(row) : (row[col.key] !== undefined ? String(row[col.key]) : "")}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

// --- TerminalInput ---
export function TerminalInput({ placeholder, value, onChange, className = "" }: {
  placeholder?: string;
  value?: string;
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  className?: string;
}) {
  return (
    <input
      type="text"
      className={`terminal-input ${className}`}
      placeholder={placeholder}
      value={value}
      onChange={onChange}
    />
  );
}

// --- BrutalistButton ---
interface BrutalistButtonProps {
  variant?: "primary" | "secondary" | "danger" | "sm" | "md";
  size?: "sm" | "md";
  onClick?: () => void;
  children: ReactNode;
  className?: string;
}

export function BrutalistButton({ variant = "primary", onClick, children, className = "", size = "md" }: BrutalistButtonProps) {
  const variantClass: Record<string, string> = {
    primary: "btn-primary",
    secondary: "btn-secondary",
    danger: "btn-danger",
  };
  const vc = variantClass[variant] || "btn-primary";
  const sizeClass = size === "sm" ? "btn-sm" : "";
  return (
    <button className={`btn ${vc} ${sizeClass} ${className}`} onClick={onClick}>
      {children}
    </button>
  );
}

// --- AsciiChart: data → ASCII bar chart ---
export function AsciiChart({ data, height = 8, width = 40 }: { data: number[]; height?: number; width?: number }) {
  const max = Math.max(...data, 1);
  const bars = data.map((v) => {
    const barHeight = Math.round((v / max) * height);
    return Array.from({ length: height }, (_, i) =>
      i >= height - barHeight ? "█" : " "
    ).join("");
  });
  return <pre className="ascii-chart">{bars.join("\n")}</pre>;
}
