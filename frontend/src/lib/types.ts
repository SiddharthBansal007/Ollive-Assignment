export interface Conversation {
  id: string;
  title: string;
  status: "active" | "cancelled" | "completed";
  provider: string;
  model: string;
  message_count: number;
  total_tokens: number;
  created_at: string;
  updated_at: string;
}

export interface Message {
  id: string;
  conversation_id: string;
  role: "user" | "assistant" | "system";
  content: string;
  pii_detected: boolean;
  pii_types: string[] | null;
  created_at: string;
}

export interface InferenceLog {
  id: string;
  conversation_id: string;
  message_id: string | null;
  provider: string;
  model: string;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  total_tokens: number | null;
  latency_ms: number | null;
  status: string;
  error_message: string | null;
  input_preview: string | null;
  output_preview: string | null;
  created_at: string;
}

export interface DashboardStats {
  total_requests: number;
  successful_requests: number;
  error_requests: number;
  error_rate: number;
  avg_latency_ms: number;
  p95_latency_ms: number;
  total_tokens: number;
  active_conversations: number;
}

export interface LatencyPoint {
  ts: string;
  avg_ms: number;
  p95_ms: number;
  p99_ms: number;
  count: number;
}

export interface ThroughputPoint {
  ts: string;
  requests: number;
  tokens: number;
  errors: number;
}

export interface ProviderBreakdown {
  provider: string;
  requests: number;
  tokens: number;
  avg_latency_ms: number;
  error_rate: number;
}

export interface ModelBreakdown {
  model: string;
  provider: string;
  requests: number;
  tokens: number;
  avg_latency_ms: number;
  error_rate: number;
}

export interface ProviderInfo {
  provider: string;
  models: string[];
  default_model: string;
  available: boolean;
}

export interface SSEToken {
  type: "token";
  content: string;
}

export interface SSEDone {
  type: "done";
  message_id: string;
  latency_ms: number;
  tokens: { prompt: number; completion: number; total: number };
  cancelled: boolean;
}

export interface SSEError {
  type: "error";
  message: string;
}

export type SSEEvent = SSEToken | SSEDone | SSEError;
