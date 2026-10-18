const API_BASE = process.env.NEXT_PUBLIC_API_URL || "/api";

// Timeout và retries — tăng lên cho HF Spaces (throttled CPU, Cloudflare LLM cold-start có thể mất 15-30s)
// Với 10s timeout cũ, frontend AbortController sẽ fire TRƯỚC khi Cloudflare trả lời → "Không thể kết nối"
const DEFAULT_TIMEOUT = 30000;  // 30s — đồng bộ với backend CLOUDFLARE_REQUEST_TIMEOUT_SECONDS
const MAX_RETRIES = 1;           // 1 retry = 2 attempts; tránh chờ 4x30s=120s khi CF bị lỗi liên tục
const RETRY_DELAY_MS = 500;

async function fetchWithTimeout(
  url: string,
  options: RequestInit & { timeout?: number } = {}
): Promise<Response> {
  const { timeout = DEFAULT_TIMEOUT, ...fetchOptions } = options;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(url, {
      ...fetchOptions,
      signal: controller.signal,
    });
    return response;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchWithRetry(
  url: string,
  options: RequestInit & { retry?: number; timeout?: number } = {}
): Promise<Response> {
  const { retry = MAX_RETRIES, ...fetchOptions } = options;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= retry; attempt++) {
    try {
      const response = await fetchWithTimeout(url, fetchOptions);
      if (response.ok || response.status >= 400 && response.status < 500) {
        return response;
      }
      if (attempt < retry) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS * (attempt + 1)));
      }
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (attempt < retry) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS * (attempt + 1)));
      }
    }
  }
  throw lastError || new Error("Request failed after retries");
}

/**
 * Thin wrapper around fetchWithRetry. Authentication is disabled in this demo
 * deployment, so no auth token/cookie is attached.
 */
export function authFetch(url: string, options?: RequestInit & { timeout?: number; retry?: number }): Promise<Response> {
  return fetchWithRetry(url, options);
}

export interface DashboardStats {
  money_laundering: {
    wallet_count: number;
    alert_count: number;
    icon: string;
    color: string;
  };
  manipulation: {
    wallet_count: number;
    alert_count: number;
    icon: string;
    color: string;
  };
  scam: {
    wallet_count: number;
    alert_count: number;
    icon: string;
    color: string;
  };
  overview: {
    total_wallets: number;
    total_alerts: number;
    critical_alerts: number;
    alerts_today: number;
    total_blocked: number;
  };
}

export interface Wallet {
  id: string;
  address: string;
  label: string | null;
  entity_type: string;
  account_status: string;
  risk_score: number;
  risk_category: string | null;
  total_transactions: number;
  first_seen_at: string;
  last_activity_at: string;
  flagged_at: string | null;
  notes: string | null;
  ai_insight?: string;
}

export interface WalletConnection {
  address: string;
  direction: "incoming" | "outgoing";
  tx_count: number;
  total_value_eth: number;
  label: string | null;
  entity_type: string;
  risk_score: number;
  account_status: string;
}

export interface WalletConnectionsResponse {
  wallet: {
    address: string;
    label: string | null;
    risk_score: number;
    entity_type: string;
  };
  connections: WalletConnection[];
  total_connections: number;
}

export interface Alert {
  alert_id: string;
  wallet_address: string;
  alert_type: string;
  severity: string;
  message: string;
  risk_score: number;
  context: Record<string, unknown>;
  detected_at: string;
  acknowledged: boolean;
}

export interface BlockedTransfer {
  id: string;
  sender_address: string;
  receiver_address: string;
  amount_eth: number;
  risk_score: number;
  block_reason: string;
  user_warning_count: number;
  blocked_at: string;
}

export interface WalletBalance {
  address: string;
  balance_wei: string;
  balance_eth: number;
  risk_score: number;
  total_transactions: number;
}

export interface Transaction {
  tx_hash: string;
  from_address: string;
  to_address: string;
  value_wei: string;
  block_number: number;
  timestamp: string;
  gas_price: string;
  gas_used: number;
  status: number;
  is_flagged: boolean;
  flag_reason: string | null;
}

export interface TransferResponse {
  status: "success" | "warning" | "blocked";
  requires_confirmation?: boolean;
  receiver_risk?: number;
  current_warnings?: number;
  max_warnings?: number;
  message: string;
  warning_text?: string;
  tx_hash?: string;
}

export interface FlowStats {
  date: string;
  inflow: number;
  outflow: number;
}

export interface AssistantChatResponse {
  answer: string;
  context: {
    role: string;
    screen_scope?: string;
    overview: {
      total_wallets: number;
      total_alerts: number;
      critical_alerts: number;
      alerts_today: number;
      total_blocked: number;
    };
    top_risky_wallets: Array<{
      address: string;
      label: string | null;
      risk_score: number;
      account_status: string;
    }>;
    wallet_focus?: {
      address: string;
      exists: boolean;
      risk_score: number;
      account_status: string | null;
      label: string | null;
      transaction_count: number;
      alert_count: number;
    } | null;
  };
  sources: string[];
  knowledge_sources: Array<{
    source: string;
    heading: string;
    score: number;
  }>;
  model_enabled: boolean;
}

function unwrapApiResponse<T>(payload: unknown): T {
  if (payload && typeof payload === "object" && "status" in payload && "data" in payload) {
    return (payload as { data: T }).data;
  }
  return payload as T;
}

function extractErrorMessage(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== "object") return fallback;
  const obj = payload as Record<string, unknown>;
  if (typeof obj.error === "string") return obj.error;
  if (typeof obj.detail === "string") return obj.detail;
  if (typeof obj.message === "string") return obj.message;
  if (obj.data && typeof obj.data === "object") {
    const data = obj.data as Record<string, unknown>;
    if (typeof data.error === "string") return data.error;
    if (typeof data.message === "string") return data.message;
  }
  return fallback;
}

export { formatEth, formatEthValue } from "./utils";

export async function askDashboardAssistant(
  message: string,
  role: string,
  walletAddress?: string,
  conversationHistory?: Array<{ role: string; content: string }>,
  screenScope = "dashboard",
  assistantContext?: Record<string, unknown>
): Promise<AssistantChatResponse> {
  try {
    const res = await authFetch(`${API_BASE}/assistant/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        role,
        wallet_address: walletAddress || null,
        screen_scope: screenScope,
        conversation_history: conversationHistory || [],
        context: assistantContext || null,
      }),
    });

    if (!res.ok) {
      console.warn(`Assistant chat response not ok: ${res.status}`);
      return {
        answer: `Không thể lấy câu trả lời từ trợ lý (lỗi ${res.status}). Vui lòng thử lại.`,
        context: { role, screen_scope: screenScope, overview: { total_wallets: 0, total_alerts: 0, critical_alerts: 0, alerts_today: 0, total_blocked: 0 }, top_risky_wallets: [] },
        sources: [],
        knowledge_sources: [],
        model_enabled: false,
      };
    }

    return res.json();
  } catch (error) {
    console.error("Assistant chat error:", error);
    return {
      answer: "Không thể kết nối với trợ lý. Vui lòng kiểm tra kết nối mạng và thử lại.",
      context: { role, screen_scope: screenScope, overview: { total_wallets: 0, total_alerts: 0, critical_alerts: 0, alerts_today: 0, total_blocked: 0 }, top_risky_wallets: [] },
      sources: [],
      knowledge_sources: [],
      model_enabled: false,
    };
  }
}

// API Functions
export async function fetchDashboardStats(chain = "ethereum"): Promise<DashboardStats> {
  try {
    const res = await authFetch(`${API_BASE}/statistics/dashboard?chain=${chain}`);
    if (!res.ok) return DEFAULT_DASHBOARD_STATS;
    const payload = await res.json();
    return unwrapApiResponse<DashboardStats>(payload);
  } catch (err) {
    console.error("fetchDashboardStats error:", err);
    return DEFAULT_DASHBOARD_STATS;
  }
}

const DEFAULT_DASHBOARD_STATS: DashboardStats = {
  money_laundering: { wallet_count: 0, alert_count: 0, icon: "shield", color: "blue" },
  manipulation: { wallet_count: 0, alert_count: 0, icon: "activity", color: "amber" },
  scam: { wallet_count: 0, alert_count: 0, icon: "alert-triangle", color: "red" },
  overview: { total_wallets: 0, total_alerts: 0, critical_alerts: 0, alerts_today: 0, total_blocked: 0 }
};

export async function fetchWallets(params?: {
  risk_category?: string;
  account_status?: string;
  min_risk_score?: number;
  limit?: number;
}): Promise<Wallet[]> {
  try {
    const searchParams = new URLSearchParams();
    if (params?.risk_category) searchParams.set("risk_category", params.risk_category);
    if (params?.account_status) searchParams.set("account_status", params.account_status);
    if (params?.min_risk_score) searchParams.set("min_risk_score", params.min_risk_score.toString());
    if (params?.limit) searchParams.set("limit", params.limit.toString());

    const res = await authFetch(`${API_BASE}/wallets?${searchParams}`);
    if (!res.ok) return [];
    const data = await res.json();
    return data.wallets || [];
  } catch (err) {
    console.error("fetchWallets error:", err);
    return [];
  }
}

export interface WalletStats {
  address: string;
  eth_sent: number;
  eth_received: number;
  eth_balance: number;
  sent_count: number;
  received_count: number;
  total_transactions: number;
  account_status: string;
  wallet_info: {
    label: string | null;
    entity_type: string;
    risk_score: number;
    account_status: string | null;
  } | null;
}

export interface WalletTransaction {
  tx_hash: string;
  direction: "sent" | "received";
  counterparty: string;
  counterparty_label: string | null;
  counterparty_risk: number;
  value_eth: number;
  block_number: number;
  timestamp: string | null;
  is_flagged: boolean;
  flag_reason: string | null;
}

export async function fetchWalletStats(address: string): Promise<WalletStats> {
  const normalizedAddress = address.toLowerCase().trim();
  if (!/^0x[a-f0-9]{40}$/.test(normalizedAddress)) {
    throw new Error("Invalid wallet address format");
  }
  const res = await authFetch(`${API_BASE}/wallets/${normalizedAddress}/stats`);
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(extractErrorMessage(body, `Failed to fetch wallet stats (${res.status})`));
  }
  const payload = await res.json();
  return unwrapApiResponse<WalletStats>(payload);
}

export async function fetchWalletTransactionHistory(
  address: string,
  limit = 50
): Promise<WalletTransaction[]> {
  const normalizedAddress = address.toLowerCase().trim();
  if (!/^0x[a-f0-9]{40}$/.test(normalizedAddress)) {
    throw new Error("Invalid wallet address format");
  }
  const res = await authFetch(`${API_BASE}/wallet/${normalizedAddress}/transactions?limit=${limit}`, {
    timeout: 10000,
    retry: 2,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(extractErrorMessage(body, `Failed to fetch wallet transactions (${res.status})`));
  }
  const payload = await res.json();
  const data = unwrapApiResponse<{ transactions: WalletTransaction[] }>(payload);
  return data.transactions || [];
}

export async function updateWalletStatus(
  address: string,
  status: string,
  notes?: string
): Promise<Wallet> {
  const res = await authFetch(`${API_BASE}/wallet/${address}/status`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status, notes }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(extractErrorMessage(body, `Failed to update wallet status (${res.status})`));
  }
  const payload = await res.json();
  return unwrapApiResponse<Wallet>(payload);
}

export async function fetchWalletConnections(address: string): Promise<WalletConnectionsResponse> {
  const res = await authFetch(`${API_BASE}/wallet/${address}/connections`);
  if (!res.ok) throw new Error("Failed to fetch wallet connections");
  const payload = await res.json();
  return unwrapApiResponse<WalletConnectionsResponse>(payload);
}

export async function fetchRecentAlerts(
  limit = 500,
  severity?: string,
  search?: string,
  chain = "ethereum"
): Promise<{ alerts: Alert[]; statistics: Record<string, unknown> }> {
  const params = new URLSearchParams();
  params.set("limit", limit.toString());
  params.set("chain", chain);
  if (severity && severity !== "all") params.set("severity", severity);
  if (search && search.trim()) params.set("search", search.trim());

  try {
    const res = await authFetch(`${API_BASE}/alerts/recent?${params}`);
    if (!res.ok) {
      console.warn(`fetchRecentAlerts returned ${res.status}`);
      return { alerts: [], statistics: {} };
    }
    const data = await res.json();
    return { alerts: data.alerts || [], statistics: data.statistics || {} };
  } catch (err) {
    console.error("fetchRecentAlerts error:", err);
    return { alerts: [], statistics: {} };
  }
}

export async function fetchLatestAlerts(): Promise<Alert[]> {
  const res = await authFetch(`${API_BASE}/alerts/latest`);
  if (!res.ok) throw new Error("Failed to fetch latest alerts");
  const data = await res.json();
  return data.alerts || [];
}

export async function fetchBlockedTransfers(
  limit = 500,
  search?: string,
  minRisk?: number,
  chain = "ethereum"
): Promise<{ blocked_transfers: BlockedTransfer[]; statistics: Record<string, unknown> }> {
  try {
    const params = new URLSearchParams();
    params.set("limit", limit.toString());
    params.set("chain", chain);
    if (search && search.trim()) params.set("search", search.trim());
    if (minRisk !== undefined) params.set("min_risk", minRisk.toString());

    const res = await authFetch(`${API_BASE}/blocked-transfers?${params}`);
    if (!res.ok) {
      console.warn(`fetchBlockedTransfers returned ${res.status}`);
      return { blocked_transfers: [], statistics: {} };
    }
    const data = await res.json();
    return { blocked_transfers: data.blocked_transfers || [], statistics: data.statistics || {} };
  } catch (err) {
    console.error("fetchBlockedTransfers error:", err);
    return { blocked_transfers: [], statistics: {} };
  }
}

export async function fetchFlowStats(chain = "ethereum"): Promise<FlowStats[]> {
  try {
    const res = await authFetch(`${API_BASE}/statistics/flow?minutes=5&chain=${chain}`);
    if (!res.ok) {
      return [];
    }

    const data = await res.json();
    const flowData = data.flow_data || data;
    if (!Array.isArray(flowData)) {
      return [];
    }

    return flowData.map((item: { date: string; inflow_eth?: number; outflow_eth?: number; inflow?: number; outflow?: number }) => ({
      date: item.date,
      inflow: item.inflow_eth ?? item.inflow ?? 0,
      outflow: item.outflow_eth ?? item.outflow ?? 0,
    }));
  } catch (err) {
    console.error("fetchFlowStats error:", err);
    return [];
  }
}

export interface UserHistory {
  blocked_transfers: BlockedTransfer[];
  successful_transactions: UserTransaction[];
  warnings: UserWarning[];
  summary?: {
    total_transactions: number;
    total_blocked: number;
    total_warnings: number;
    warning_count: number;
  };
}

export interface UserTransaction {
  id?: string;
  tx_hash: string;
  from_address: string;
  to_address: string;
  value_eth?: number;
  value_wei?: string;
  timestamp?: string | null;
  status?: number;
  is_flagged?: boolean;
  flag_reason?: string | null;
}

export interface UserWarning {
  id: string;
  wallet_address: string;
  target_address: string;
  warning_type: string;
  risk_score: number;
  user_action: string;
  warning_number: number;
  created_at: string;
}

export async function fetchUserHistory(walletAddress: string): Promise<UserHistory> {
  const res = await authFetch(`${API_BASE}/user/${walletAddress}/history`);
  if (!res.ok) throw new Error("Failed to fetch user history");
  const payload = await res.json();
  return unwrapApiResponse<UserHistory>(payload);
}

export async function fetchWalletBalance(address: string): Promise<WalletBalance> {
  const res = await authFetch(`${API_BASE}/wallet/${address}/balance`);
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(extractErrorMessage(body, `Failed to fetch wallet balance (${res.status})`));
  }
  const payload = await res.json();
  return unwrapApiResponse<WalletBalance>(payload);
}



export async function sendProtectedTransfer(
  fromAddress: string,
  toAddress: string,
  amountEth: number,
  confirmRisk = false,
  chain = "ethereum",
  asset = "ETH"
): Promise<TransferResponse> {
  const res = await authFetch(`${API_BASE}/transfer/protected`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      from_wallet_id: fromAddress,
      to_wallet_id: toAddress,
      to_address: toAddress,
      amount: amountEth,
      amount_eth: amountEth,
      chain: chain,
      asset: asset,
      confirm_risk: confirmRisk,
    })
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(extractErrorMessage(body, `Failed to send transfer (${res.status})`));
  }
  const payload = await res.json();
  return unwrapApiResponse<TransferResponse>(payload);
}

export async function sendFeedback(category: string, message: string, wallet_address?: string): Promise<{ success: boolean }> {
  const res = await authFetch(`${API_BASE}/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ category, message, wallet_address })
  });
  if (!res.ok) throw new Error("Failed to send feedback");
  return res.json();
}

export async function sendTestNotification(): Promise<{ message: string; timestamp: string }> {
  const res = await authFetch(`${API_BASE}/ops/security/notifications/test`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      channel: "email",
      recipient: "admin@sentinel.io",
      severity: "LOW",
      message: "Test notification from Blockchain AI Sentinel"
    })
  });
  if (!res.ok) throw new Error("Failed to send test notification");
  return res.json();
}

export async function fetchFeedbackStats(): Promise<{ total_feedback: number; avg_sentiment?: number; categories: Record<string, number> }> {
  const res = await authFetch(`${API_BASE}/feedback/stats`);
  if (!res.ok) throw new Error("Failed to fetch feedback stats");
  return res.json();
}

export async function fetchAuditLogs(limit = 100): Promise<any[]> {
  const res = await authFetch(`${API_BASE}/admin/diagnostics/logs?limit=${limit}`);
  if (!res.ok) throw new Error("Failed to fetch audit logs");
  const data = await res.json();
  return data.logs || data;
}

export async function analyzeAddress(address: string): Promise<{
  address: string;
  risk_score: number;
  risk_level: string;
  details: Record<string, any>;
  ai_insight: string;
  detection_count: number;
}> {
  const res = await authFetch(`${API_BASE}/analyze/${address}`, { timeout: 10000, retry: 2 });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(extractErrorMessage(body, `Failed to analyze address (${res.status})`));
  }
  const payload = await res.json();
  return unwrapApiResponse(payload);
}

export interface FeatureConfig {
  id: string;
  feature_key: string;
  enabled: boolean;
  expression?: string;
  created_at?: string;
}

export async function fetchFeatureConfigs(enabledOnly: boolean = true): Promise<FeatureConfig[]> {
  const params = enabledOnly ? "?enabled_only=true" : "";
  const res = await authFetch(`${API_BASE}/admin/features${params}`, { timeout: 10000, retry: 1 });
  if (!res.ok) throw new Error("Failed to fetch feature configs");
  const data = await res.json();
  return data.items || data.features || [];
}

export interface ModelRegistryItem {
  id: string;
  model_name: string;
  version: string;
  framework: string;
  is_active: boolean;
  artifact_uri: string;
  promoted_at?: string;
  created_at?: string;
}

export async function fetchModelRegistry(activeOnly: boolean = true): Promise<ModelRegistryItem[]> {
  const params = activeOnly ? "?active_only=true" : "";
  const res = await authFetch(`${API_BASE}/admin/models${params}`, { timeout: 10000, retry: 1 });
  if (!res.ok) throw new Error("Failed to fetch model registry");
  const data = await res.json();
  return data.items || [];
}

export async function fetchPipelineMetrics(limit: number = 100): Promise<any[]> {
  const res = await authFetch(`${API_BASE}/admin/models/metrics?limit=${limit}`, { timeout: 10000, retry: 1 });
  if (!res.ok) throw new Error("Failed to fetch pipeline metrics");
  const data = await res.json();
  return data.items || [];
}

export interface TestUser {
  id: string;
  username: string;
  email: string;
  role: "user" | "analyst" | "admin";
  wallet_address: string;
  warning_count: number;
  is_active: boolean;
  status: "active" | "idle" | "blocked";
  lastAction: string;
  riskLevel: "low" | "medium" | "high";
}

export async function fetchTestUsers(): Promise<TestUser[]> {
  // auth_router is mounted with prefix "/auth" -> endpoint is /auth/users
  const res = await authFetch(`${API_BASE}/auth/users?limit=100`);
  if (!res.ok) return [];
  const data = await res.json();
  return data.users.map((u: any) => ({
    id: u.id,
    username: u.username,
    email: u.email,
    role: u.role,
    wallet_address: u.wallet_address || "",
    warning_count: u.warning_count || 0,
    is_active: u.is_active,
    status: u.warning_count >= 3 ? "blocked" : "active",
    lastAction: "",
    riskLevel: u.warning_count >= 3 ? "high" : u.warning_count > 0 ? "medium" : "low",
  }));
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  contact_email?: string;
  api_key?: string;
  is_active: boolean;
  status?: string;
  users?: number;
  api_calls?: string;
}

export async function fetchOrganizations(): Promise<{ count: number; items: Organization[] }> {
  // organizations endpoint lives under the System Admin group: /ops/system/organizations
  const res = await authFetch(`${API_BASE}/ops/system/organizations`);
  if (!res.ok) {
    return { count: 0, items: [] };
  }
  const data = await res.json();
  return data;
}


// ============================================================
// Trading console + Stress-test + Platform endpoints
// ============================================================
export interface Account {
  address: string;
  label: string | null;
  entity_type: string;
  account_status: string;
  risk_score: number;
  balance_eth: number;
  total_transactions: number;
}

export interface DemoTransferResult {
  status: "success" | "warning" | "blocked";
  tx_hash?: string;
  risk_score: number;
  risk_level: string;
  risk_categories?: Record<string, unknown>;
  allowed: boolean;
  message: string;
  sender_balance_eth: number;
  sender_balance_wei?: string;
  receiver_risk_score?: number;
  receiver_risk_level?: string;
}

export interface StressCommand {
  action: "start" | "stop";
  rate?: number;        // transactions per second
  case_mix?: "mixed" | "threats" | "normal";
  duration?: number;    // seconds, 0 = run until stopped
  seed?: string;
}

export interface StressStatus {
  running: boolean;
  rate: number;
  case_mix: string;
  injected: number;
  detected: number;
  blocked: number;
  accuracy: number;
  true_positives: number;
  false_positives: number;
  uptime_s: number;
}

export interface StressEvent {
  tx_hash: string;
  from: string;
  to: string;
  value_eth: number;
  case_type: string;
  case_label: string;
  is_threat: boolean;
  risk_score: number;
  risk_level: string;
  risk_categories: Record<string, unknown>;
  detected: boolean;
  is_tp: boolean;
  is_fp: boolean;
  blocked: boolean;
  timestamp: string;
  error?: string;
}

/** 20 seed accounts (no auth required). */
export async function fetchAccounts(limit = 20): Promise<Account[]> {
  const res = await authFetch(`${API_BASE}/accounts?limit=${limit}`);
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data) ? data : data.accounts || [];
}

/** Monitored high-risk wallets fetched from DB (mixers, phishing, darknet miners). */
export async function fetchRiskyAccounts(limit = 25, minRisk = 60): Promise<Account[]> {
  const res = await authFetch(`${API_BASE}/accounts/risky?limit=${limit}&min_risk=${minRisk}`);
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

/** Real transfer — hits BE /send (persist + AI risk + DB ledger). No-auth mode. */
export async function sendTransfer(
  sender: string,
  receiver: string,
  amount: number,
  chain = "ethereum",
  asset = "ETH",
): Promise<DemoTransferResult> {
  const res = await authFetch(`${API_BASE}/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sender, receiver, amount, chain, asset }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(extractErrorMessage(body, `Transfer failed (${res.status})`));
  }
  const payload = await res.json();
  const data = unwrapApiResponse<DemoTransferResult>(payload);
  // /send returns risk fields at top level (status/tx_hash/risk_*). Normalise.
  return {
    status: data.status === "success" ? "success" : /block/i.test(String(data.status)) ? "blocked" : "warning",
    tx_hash: data.tx_hash,
    risk_score: typeof data.receiver_risk_score === "number" ? data.receiver_risk_score : data.risk_score || 0,
    risk_level: data.receiver_risk_level || data.risk_level || "LOW",
    allowed: data.status === "success",
    message: data.message || (data.status === "success" ? "Transfer completed" : "Transfer blocked"),
    sender_balance_eth: data.sender_balance_eth ?? 0,
  };
}

export async function controlStressTest(cmd: StressCommand): Promise<{ ok: boolean; running: boolean; message: string }> {
  const res = await authFetch(`${API_BASE}/admin/stress`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cmd),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(extractErrorMessage(body, `Stress control failed (${res.status})`));
  }
  return res.json();
}

export async function fetchStressStatus(): Promise<StressStatus> {
  const res = await authFetch(`${API_BASE}/admin/stress/status`);
  if (!res.ok) {
    return {
      running: false, rate: 0, case_mix: "mixed", injected: 0, detected: 0,
      blocked: 0, accuracy: 0, true_positives: 0, false_positives: 0, uptime_s: 0,
    };
  }
  return res.json();
}

export async function fetchStressEvents(limit = 50): Promise<StressEvent[]> {
  const res = await authFetch(`${API_BASE}/admin/stress/events?limit=${limit}`);
  if (!res.ok) return [];
  const data = await res.json();
  return data.events || [];
}
