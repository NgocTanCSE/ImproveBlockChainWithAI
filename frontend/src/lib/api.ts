const API_BASE = process.env.NEXT_PUBLIC_API_URL || "/api";



const DEFAULT_TIMEOUT = 30000;
const MAX_RETRIES = 1;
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



export function fetchAPI(url: string, options?: RequestInit & { timeout?: number; retry?: number }): Promise<Response> {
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
  direction: "incoming" | "outgoing" | "both";
  tx_count: number;
  total_value_eth: number;
  in_tx_count?: number;
  out_tx_count?: number;
  in_value_eth?: number;
  out_value_eth?: number;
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
    const res = await fetchAPI(`${API_BASE}/assistant/chat`, {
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


export async function fetchDashboardStats(chain = "ethereum"): Promise<DashboardStats> {
  try {
    const res = await fetchAPI(`${API_BASE}/statistics/dashboard?chain=${chain}`);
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

    const res = await fetchAPI(`${API_BASE}/wallets?${searchParams}`);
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
  net_flow_eth?: number;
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
  const res = await fetchAPI(`${API_BASE}/wallets/${normalizedAddress}/stats`);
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
  const res = await fetchAPI(`${API_BASE}/wallet/${normalizedAddress}/transactions?limit=${limit}`, {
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
  reason?: string
): Promise<Wallet> {
  const normalized = address.toLowerCase().trim();
  const res = await fetchAPI(`${API_BASE}/wallet/${normalized}/status`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      status,
      reason: reason || "Manual status change",
    }),
    retry: 0,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(extractErrorMessage(body, `Failed to update wallet status (${res.status})`));
  }
  const payload = await res.json();
  return unwrapApiResponse<Wallet>(payload);
}

export async function fetchWalletConnections(address: string): Promise<WalletConnectionsResponse> {
  const res = await fetchAPI(`${API_BASE}/wallet/${address}/connections`);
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
    const res = await fetchAPI(`${API_BASE}/alerts/recent?${params}`);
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
  const res = await fetchAPI(`${API_BASE}/alerts/latest`);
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

    const res = await fetchAPI(`${API_BASE}/blocked-transfers?${params}`);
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
    const res = await fetchAPI(`${API_BASE}/statistics/flow?minutes=5&chain=${chain}`);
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
  const res = await fetchAPI(`${API_BASE}/user/${walletAddress}/history`);
  if (!res.ok) throw new Error("Failed to fetch user history");
  const payload = await res.json();
  return unwrapApiResponse<UserHistory>(payload);
}

export async function fetchWalletBalance(address: string): Promise<WalletBalance> {
  const res = await fetchAPI(`${API_BASE}/wallet/${address}/balance`);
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
  const res = await fetchAPI(`${API_BASE}/transfer/protected`, {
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
    // The backend refuses blocked transfers with HTTP 403 (same contract as /send).
    // The envelope keeps the structured detail under error.details.
    if (res.status === 403 && body) {
      const record = body as { error?: { details?: unknown }; detail?: unknown; status?: string };
      const fromEnvelope =
        record.error?.details && typeof record.error.details === "object"
          ? (record.error.details as Record<string, unknown>)
          : null;
      const fromDetail =
        record.detail && typeof record.detail === "object"
          ? (record.detail as Record<string, unknown>)
          : null;
      const resolved = fromEnvelope ?? fromDetail ?? (body as Record<string, unknown>);
      if (resolved.blocked === true || resolved.status === "blocked") {
        return {
          status: "blocked",
          requires_confirmation: false,
          receiver_risk: Number(resolved.receiver_risk ?? resolved.risk ?? 0),
          message: String(resolved.message ?? resolved.reason ?? "Transfer blocked"),
        } as TransferResponse;
      }
    }
    throw new Error(extractErrorMessage(body, `Failed to send transfer (${res.status})`));
  }
  const payload = await res.json();
  return unwrapApiResponse<TransferResponse>(payload);
}

export async function sendFeedback(category: string, message: string, wallet_address?: string): Promise<{ success: boolean }> {
  const res = await fetchAPI(`${API_BASE}/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ category, message, wallet_address })
  });
  if (!res.ok) throw new Error("Failed to send feedback");
  return res.json();
}

export async function sendTestNotification(): Promise<{ message: string; timestamp: string }> {
  const res = await fetchAPI(`${API_BASE}/ops/security/notifications/test`, {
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
  const res = await fetchAPI(`${API_BASE}/feedback/stats`);
  if (!res.ok) throw new Error("Failed to fetch feedback stats");
  return res.json();
}

export async function fetchAuditLogs(limit = 100): Promise<any[]> {
  const res = await fetchAPI(`${API_BASE}/admin/diagnostics/logs?limit=${limit}`);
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
  const res = await fetchAPI(`${API_BASE}/analyze/${address}`, { timeout: 10000, retry: 2 });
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
  const res = await fetchAPI(`${API_BASE}/admin/features${params}`, { timeout: 10000, retry: 1 });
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
  const res = await fetchAPI(`${API_BASE}/admin/models${params}`, { timeout: 10000, retry: 1 });
  if (!res.ok) throw new Error("Failed to fetch model registry");
  const data = await res.json();
  return data.items || [];
}

export async function fetchPipelineMetrics(limit: number = 100): Promise<any[]> {
  const res = await fetchAPI(`${API_BASE}/admin/models/metrics?limit=${limit}`, { timeout: 10000, retry: 1 });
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

  const res = await fetchAPI(`${API_BASE}/ops/system/organizations`);
  if (!res.ok) {
    return { count: 0, items: [] };
  }
  const data = await res.json();
  return data;
}





export interface StressCommand {
  action: "start" | "stop";
  rate?: number;
  case_mix?: "mixed" | "threats" | "normal";
  duration?: number;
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


export async function controlStressTest(cmd: StressCommand): Promise<{ ok: boolean; running: boolean; message: string }> {
  const res = await fetchAPI(`${API_BASE}/admin/stress`, {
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
  const res = await fetchAPI(`${API_BASE}/admin/stress/status`);
  if (!res.ok) {
    return {
      running: false, rate: 0, case_mix: "mixed", injected: 0, detected: 0,
      blocked: 0, accuracy: 0, true_positives: 0, false_positives: 0, uptime_s: 0,
    };
  }
  return res.json();
}

export async function fetchStressEvents(limit = 50): Promise<StressEvent[]> {
  const res = await fetchAPI(`${API_BASE}/admin/stress/events?limit=${limit}`);
  if (!res.ok) return [];
  const data = await res.json();
  return data.events || [];
}

/* ------------------------------------------------------------------ *
 * Wallet Intelligence — AI risk assessment + multi-hop network graph
 * ------------------------------------------------------------------ */

export type WalletRiskSignal = {
  detected: boolean;
  confidence: number;
  reasons: string[];
};

export type WalletMlPrediction = {
  ml_score: number;
  ml_confidence: number;
  ml_probability?: number;
  ml_threshold?: number;
  ml_available: boolean;
  ml_reason?: string;
};

export type WalletRiskBreakdown = {
  money_laundering: WalletRiskSignal;
  wash_trading: WalletRiskSignal;
  scam: WalletRiskSignal;
  ml_prediction: WalletMlPrediction;
};

export type WalletDeepScanCycle = {
  type?: string;
  counterparty?: string;
  out_tx?: string;
  in_tx?: string;
  time_diff_seconds?: number;
  value?: number | string;
};

export type WalletDeepScan = {
  wallet?: string;
  scan_timestamp?: string;
  cycle_detected?: boolean;
  cycles?: WalletDeepScanCycle[];
  trace_back?: {
    address?: string;
    primary_sources?: Array<[string, number]>;
    total_traced_value?: number;
  };
  risk_indicators?: Record<string, boolean>;
  summary?: string;
} | null;

export type WalletModelHealth = {
  available: boolean;
  model_version?: string | null;
  trained_at?: string | null;
  runtime_sklearn?: string | null;
  artifact_sklearn?: string | null;
  version_mismatch?: boolean;
  artifact_warnings?: string[];
  n_features?: number;
  decision_threshold?: number;
  metrics?: {
    accuracy?: number;
    precision?: number;
    recall?: number;
    f1_score?: number;
    cv_f1?: number;
  };
};

export type WalletScanResult = {
  address: string;
  status: "ok" | "never_scanned" | string;
  risk_score: number;
  stored_risk_score: number;
  headline_score: number;
  headline_level: string;
  score_delta: number;
  risk_level: string;
  confidence: number;
  blacklisted: boolean;
  model: string | null;
  model_health: WalletModelHealth | null;
  detection_count: number;
  transaction_count: number;
  feature_count: number;
  assessed_at: string | null;
  stale: boolean;
  cached: boolean;
  details: {
    breakdown?: WalletRiskBreakdown;
    deep_scan?: WalletDeepScan;
    contributions?: { ml?: number; heuristic?: number };
    window?: { tx_count?: number; from?: string | null; to?: string | null; chain?: string };
    raw_insight?: string | null;
  };
  ai_insight: string | null;
  suggested_actions: string[];
  recommended_action: string;
};

export type WalletRiskHistoryItem = {
  score: number;
  risk_level: string;
  model: string | null;
  confidence: number;
  assessed_at: string | null;
};

export type WalletNetworkNode = {
  id: string;
  label: string | null;
  entity_type: string;
  risk_score: number;
  account_status: string | null;
  is_blacklisted: boolean;
  is_sink: boolean;
  invalid_address: boolean;
  hop: number;
  is_root?: boolean;
  in_tx_count: number;
  out_tx_count: number;
  in_value_eth: number;
  out_value_eth: number;
  tx_count: number;
  degree: number;
};

export type WalletNetworkEdge = {
  source: string;
  target: string;
  tx_count: number;
  total_value_eth: number;
  first_seen: string | null;
  last_seen: string | null;
  flagged_count: number;
  risk_score: number;
};

export type WalletNetworkAnalysis = {
  clusters: Array<{
    id: number;
    size: number;
    members: string[];
    max_risk: number;
    blacklisted_count: number;
  }>;
  cycles: Array<{ path: string[]; hop_count: number; total_value_eth: number }>;
  hubs: Array<{
    address: string;
    inbound_from: number;
    outbound_to: number;
    total_value_eth: number;
  }>;
  bridges: Array<{ address: string; disconnects: number }>;
  pass_through: Array<{
    address: string;
    in_eth: number;
    out_eth: number;
    ratio: number;
  }>;
};

export type WalletNetwork = {
  root: string;
  chain: string;
  depth: number;
  direction: string;
  truncated: boolean;
  hidden_nodes: number;
  nodes: WalletNetworkNode[];
  edges: WalletNetworkEdge[];
  stats: {
    nodes: number;
    edges: number;
    total_edge_value_eth: number;
    risky_nodes: number;
    blacklisted_nodes: number;
    max_hop: number;
    sink_nodes: number;
  };
  analysis: WalletNetworkAnalysis;
};

export type WalletNetworkParams = {
  depth?: number;
  limitNodes?: number;
  minValueEth?: number;
  direction?: "both" | "in" | "out";
  chain?: string;
};

export async function fetchWalletRisk(address: string): Promise<WalletScanResult> {
  const normalized = address.toLowerCase().trim();
  const res = await fetchAPI(`${API_BASE}/wallets/${normalized}/risk`, {
    timeout: 20000,
    retry: 1,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(extractErrorMessage(body, `Failed to fetch wallet risk (${res.status})`));
  }
  return unwrapApiResponse<WalletScanResult>(await res.json());
}

export async function scanWallet(
  address: string,
  options: { force?: boolean; txLimit?: number; windowDays?: number; chain?: string } = {}
): Promise<WalletScanResult> {
  const normalized = address.toLowerCase().trim();
  const res = await fetchAPI(`${API_BASE}/wallets/${normalized}/scan`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      force: options.force ?? false,
      tx_limit: options.txLimit ?? 500,
      window_days: options.windowDays ?? 365,
      chain: options.chain ?? "ethereum",
    }),
    timeout: 60000,
    retry: 0,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(extractErrorMessage(body, `Wallet scan failed (${res.status})`));
  }
  return unwrapApiResponse<WalletScanResult>(await res.json());
}

export async function fetchWalletRiskHistory(
  address: string,
  limit = 20
): Promise<WalletRiskHistoryItem[]> {
  const normalized = address.toLowerCase().trim();
  const res = await fetchAPI(
    `${API_BASE}/wallets/${normalized}/risk/history?limit=${limit}`,
    { timeout: 15000, retry: 1 }
  );
  if (!res.ok) return [];
  const data = unwrapApiResponse<{ history: WalletRiskHistoryItem[] }>(await res.json());
  return data.history || [];
}

export async function fetchWalletNetwork(
  address: string,
  params: WalletNetworkParams = {}
): Promise<WalletNetwork> {
  const normalized = address.toLowerCase().trim();
  const search = new URLSearchParams();
  if (params.depth) search.set("depth", String(params.depth));
  if (params.limitNodes) search.set("limit_nodes", String(params.limitNodes));
  if (params.minValueEth !== undefined) search.set("min_value_eth", String(params.minValueEth));
  if (params.direction) search.set("direction", params.direction);
  search.set("chain", params.chain || "ethereum");
  const res = await fetchAPI(
    `${API_BASE}/wallets/${normalized}/network?${search.toString()}`,
    { timeout: 30000, retry: 1 }
  );
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(extractErrorMessage(body, `Failed to fetch wallet network (${res.status})`));
  }
  return unwrapApiResponse<WalletNetwork>(await res.json());
}
