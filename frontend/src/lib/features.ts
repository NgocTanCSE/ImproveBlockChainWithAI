import { Activity, BarChart, Bell, Box, Cpu, Database, FileCheck, Key, Layers, Mail, Monitor, Send, Server, Settings, Shield, SquareTerminal, Upload, Users, Wallet, Zap } from "lucide-react";

export type FeatureGroup = "overview" | "operations" | "security" | "compliance" | "ai-ml" | "system" | "settings" | "utilities";

export const FEATURE_GROUP_LABELS: Record<FeatureGroup, string> = {
  overview: "Overview",
  operations: "Operations",
  security: "Security",
  compliance: "Compliance",
  "ai-ml": "AI / ML",
  system: "System",
  settings: "Settings",
  utilities: "Utilities",
};

export const FEATURE_GROUP_ORDER: FeatureGroup[] = ["overview", "operations", "security", "compliance", "ai-ml", "system", "settings", "utilities"];

export type FeatureDefinition = {
  id: number;
  label: string;
  group: FeatureGroup;
  icon: string;
  href?: string;
};

export type FeatureItem = FeatureDefinition;

export function getDefaultFeature() {
  return FEATURES.find((item) => item.id === 0) ?? FEATURES[0];
}

export const FEATURES: FeatureDefinition[] = [
  { id: 0, label: "Live Overview", group: "overview", icon: "Layers" },
  { id: 1, label: "Trade Terminal", group: "operations", href: "/trade", icon: "Zap" },
  { id: 2, label: "Send Transfer", group: "operations", icon: "Send" },
  { id: 3, label: "Sentinel Wallet", group: "operations", href: "/user/exchange", icon: "Wallet" },
  { id: 4, label: "Alert Queue", group: "security", icon: "Bell" },
  { id: 5, label: "Case Queue", group: "security", icon: "Shield" },
  { id: 6, label: "Notifications", group: "security", icon: "Mail" },
  { id: 7, label: "Policy Rules", group: "compliance", icon: "FileCheck" },
  { id: 8, label: "Audit", group: "compliance", icon: "Monitor" },
  { id: 9, label: "Batch Upload", group: "compliance", icon: "Upload" },
  { id: 10, label: "Reporting", group: "compliance", icon: "BarChart" },
  { id: 11, label: "Feature Store", group: "ai-ml", icon: "Cpu" },
  { id: 12, label: "Model Registry", group: "ai-ml", icon: "Server" },
  { id: 13, label: "Organizations", group: "system", icon: "Users" },
  { id: 14, label: "API Access", group: "system", icon: "Key" },
  { id: 15, label: "Pipeline Ops", group: "system", icon: "Box" },
  { id: 16, label: "Diagnostics Logs", group: "system", icon: "SquareTerminal" },
  { id: 17, label: "SLO", group: "system", icon: "Activity" },
  { id: 18, label: "Data Integrity", group: "system", icon: "Database" },
  { id: 19, label: "Settings", group: "settings", icon: "Settings" },
  { id: 20, label: "Stress Console", group: "utilities", href: "/stress", icon: "SquareTerminal" },
];

export const FEATURE_ICONS: Record<string, any> = {
  Layers,
  Zap,
  Send,
  Wallet,
  Bell,
  Shield,
  Mail,
  FileCheck,
  Monitor,
  Upload,
  BarChart,
  Cpu,
  Server,
  Users,
  Key,
  Box,
  SquareTerminal,
  Activity,
  Database,
  Settings,
};

export function getFeatureById(id: number): FeatureDefinition | undefined {
  return FEATURES.find((feature) => feature.id === id);
}

export function getFeaturesByGroup(group: FeatureGroup): FeatureDefinition[] {
  return FEATURES.filter((feature) => feature.group === group);
}

export function getFeatureGroups(): FeatureGroup[] {
  return FEATURE_GROUP_ORDER;
}

export function isExternalRoute(feature: FeatureDefinition): boolean {
  return Boolean(feature.href);
}

export const TOTAL_FEATURES = FEATURES.length;
