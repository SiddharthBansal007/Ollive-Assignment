import type {
  Conversation,
  Message,
  InferenceLog,
  DashboardStats,
  LatencyPoint,
  ThroughputPoint,
  ProviderBreakdown,
  ModelBreakdown,
  ProviderInfo,
  SSEEvent,
} from "./types";

const BASE = "/api";

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail || res.statusText);
  }
  return res.json();
}

// ── Providers ─────────────────────────────────────────────────────────────────

export const getProviders = () => req<ProviderInfo[]>("/providers");

// ── Conversations ─────────────────────────────────────────────────────────────

export const listConversations = (skip = 0, limit = 50) =>
  req<Conversation[]>(`/conversations?skip=${skip}&limit=${limit}`);

export const getConversation = (id: string) =>
  req<Conversation>(`/conversations/${id}`);

export const createConversation = (provider: string, model: string, title?: string) =>
  req<Conversation>("/conversations", {
    method: "POST",
    body: JSON.stringify({ provider, model, title }),
  });

export const cancelConversation = (id: string) =>
  req<Conversation>(`/conversations/${id}/cancel`, { method: "PATCH" });

export const deleteConversation = (id: string) =>
  fetch(`${BASE}/conversations/${id}`, { method: "DELETE" });

export const getMessages = (conversationId: string) =>
  req<Message[]>(`/conversations/${conversationId}/messages`);

// ── Streaming chat ────────────────────────────────────────────────────────────

export async function* streamMessage(
  conversationId: string,
  content: string,
  signal?: AbortSignal
): AsyncGenerator<SSEEvent> {
  const res = await fetch(`${BASE}/chat/${conversationId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content }),
    signal,
  });

  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail || "Stream failed");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      if (line.startsWith("data: ")) {
        const json = line.slice(6).trim();
        if (json) {
          try {
            yield JSON.parse(json) as SSEEvent;
          } catch {
            // malformed chunk — skip
          }
        }
      }
    }
  }
}

// ── Dashboard ─────────────────────────────────────────────────────────────────

export const getDashboardStats = (days = 7) =>
  req<DashboardStats>(`/dashboard/stats?days=${days}`);

export const getLatencySeries = (days = 7) =>
  req<LatencyPoint[]>(`/dashboard/latency?days=${days}`);

export const getThroughputSeries = (days = 7) =>
  req<ThroughputPoint[]>(`/dashboard/throughput?days=${days}`);

export const getProviderBreakdown = (days = 7) =>
  req<ProviderBreakdown[]>(`/dashboard/providers?days=${days}`);

export const getRecentLogs = (limit = 50, provider?: string, status?: string) => {
  const params = new URLSearchParams({ limit: String(limit) });
  if (provider) params.set("provider", provider);
  if (status) params.set("status", status);
  return req<InferenceLog[]>(`/dashboard/logs?${params}`);
};

export const getModelBreakdown = (days = 7) =>
  req<ModelBreakdown[]>(`/dashboard/models?days=${days}`);
