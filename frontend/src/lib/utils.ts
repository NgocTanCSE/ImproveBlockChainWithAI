import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatAddress(address: string, chars = 6): string {
  if (!address) return "";
  return `${address.slice(0, chars)}...${address.slice(-chars + 2)}`;
}

export function formatEth(wei: string | number | bigint | undefined | null): string {
  if (wei === undefined || wei === null || wei === "") return "0.00";
  try {
    const weiValue = BigInt(wei);
    const ethValue = Number(weiValue) / 1e18;
    return ethValue.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 6,
    });
  } catch {
    return "0.00";
  }
}

export function formatNumber(num: number | undefined | null): string {
  if (num == null || num === undefined) return "0";
  if (num >= 1e9) return (num / 1e9).toFixed(2) + "B";
  if (num >= 1e6) return (num / 1e6).toFixed(2) + "M";
  if (num >= 1e3) return (num / 1e3).toFixed(2) + "K";
  return num.toLocaleString();
}

export function getRiskColor(score: number): string {
  if (score >= 90) return "text-hazard";
  if (score >= 70) return "text-hazard-dim";
  if (score >= 50) return "text-dim";
  return "text-ghost";
}

export function getRiskBgColor(score: number): string {
  if (score >= 90) return "bg-hazard-glass border-hazard-hair";
  if (score >= 70) return "bg-hazard-glass/60 border-hazard-hair/60";
  if (score >= 50) return "bg-hair border-frame";
  return "bg-hair border-frame";
}

export function getRiskLevel(score: number): string {
  if (score >= 90) return "CRITICAL";
  if (score >= 70) return "HIGH";
  if (score >= 50) return "MEDIUM";
  return "LOW";
}

export function getStatusColor(status: string): string {
  switch (status) {
    case "active": return "text-dim bg-hair border-frame";
    case "under_review": return "text-dim bg-hair border-frame";
    case "suspended": return "text-hazard-dim bg-hazard-glass border-hazard-hair";
    case "frozen": return "text-hazard bg-hazard-glass border-hazard-hair";
    default: return "text-ghost bg-panel border-frame";
  }
}

export function formatEthValue(eth: number | undefined | null): string {
  if (eth === undefined || eth === null) return "0.00";
  return eth.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  });
}

export function formatDate(date: string | Date): string {
  return new Date(date).toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
