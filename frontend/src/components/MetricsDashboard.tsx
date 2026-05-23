"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import {
  LineChart, Line, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from "recharts";
import { format } from "date-fns";
import { Zap, AlertTriangle, Clock, Coins, CheckCircle, Hash, RefreshCw, ChevronDown, ChevronRight } from "lucide-react";
import {
  getDashboardStats, getLatencySeries, getThroughputSeries,
  getProviderBreakdown, getRecentLogs, getModelBreakdown,
} from "@/lib/api";
import type {
  DashboardStats, LatencyPoint, ThroughputPoint, ProviderBreakdown, InferenceLog, ModelBreakdown,
} from "@/lib/types";
import { clsx } from "clsx";

const COLORS = ["#6366f1", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#06b6d4"];

const makeFmtTs = (days: number) => (ts: string) => {
  try {
    return format(new Date(ts), days <= 1 ? "HH:mm" : "MMM d");
  } catch { return ts; }
};

const tooltipStyle = {
  contentStyle: {
    background: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: 12,
    fontSize: 12,
    color: "var(--text)",
  },
};

function StatCard({
  label, value, sub, icon: Icon, accent = "#6366f1",
}: {
  label: string; value: string | number; sub?: string; icon: React.ElementType; accent?: string;
}) {
  return (
    <div
      className="rounded-2xl border p-5 transition-shadow hover:shadow-md"
      style={{ background: "var(--surface)", borderColor: "var(--border)", boxShadow: "var(--shadow)" }}
    >
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs uppercase tracking-wider font-semibold mb-1" style={{ color: "var(--text-faint)" }}>{label}</p>
          <p className="text-2xl font-bold" style={{ color: accent }}>{value}</p>
          {sub && <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>{sub}</p>}
        </div>
        <div className="p-2.5 rounded-xl" style={{ background: accent + "18", color: accent }}>
          <Icon size={18} />
        </div>
      </div>
    </div>
  );
}

function ChartCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div
      className="rounded-2xl border p-5"
      style={{ background: "var(--surface)", borderColor: "var(--border)", boxShadow: "var(--shadow)" }}
    >
      <h3 className="text-sm font-semibold mb-4" style={{ color: "var(--text)" }}>{title}</h3>
      {children}
    </div>
  );
}

function EmptyChart() {
  return (
    <div className="flex items-center justify-center h-44 text-sm rounded-xl" style={{ color: "var(--text-faint)", background: "var(--surface-hover)" }}>
      No data yet — start chatting!
    </div>
  );
}

export default function MetricsDashboard() {
  const [days, setDays] = useState(7);
  const fmtTs = makeFmtTs(days);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [latency, setLatency] = useState<LatencyPoint[]>([]);
  const [throughput, setThroughput] = useState<ThroughputPoint[]>([]);
  const [providers, setProviders] = useState<ProviderBreakdown[]>([]);
  const [models, setModels] = useState<ModelBreakdown[]>([]);
  const [logs, setLogs] = useState<InferenceLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [secondsAgo, setSecondsAgo] = useState(0);
  const [logLimit, setLogLimit] = useState(20);
  const [logProvider, setLogProvider] = useState("");
  const [logStatus, setLogStatus] = useState("");
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const refreshIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [s, l, t, p, m, lg] = await Promise.all([
        getDashboardStats(days), getLatencySeries(days), getThroughputSeries(days),
        getProviderBreakdown(days), getModelBreakdown(days),
        getRecentLogs(logLimit, logProvider || undefined, logStatus || undefined),
      ]);
      setStats(s); setLatency(l); setThroughput(t); setProviders(p); setModels(m); setLogs(lg);
      setLastUpdated(new Date());
      setSecondsAgo(0);
    } catch { /* silently fail */ }
    setLoading(false);
  }, [days, logLimit, logProvider, logStatus]);

  useEffect(() => { load(); }, [load]);

  // Auto-refresh interval
  useEffect(() => {
    if (refreshIntervalRef.current) clearInterval(refreshIntervalRef.current);
    if (autoRefresh) {
      refreshIntervalRef.current = setInterval(load, 30_000);
    }
    return () => { if (refreshIntervalRef.current) clearInterval(refreshIntervalRef.current); };
  }, [autoRefresh, load]);

  // "Updated X seconds ago" ticker
  useEffect(() => {
    if (!lastUpdated) return;
    const t = setInterval(() => setSecondsAgo(Math.floor((Date.now() - lastUpdated.getTime()) / 1000)), 1000);
    return () => clearInterval(t);
  }, [lastUpdated]);

  const avgTokensPerRequest = stats && stats.total_requests > 0
    ? Math.round(stats.total_tokens / stats.total_requests) : 0;
  const successRate = stats && stats.total_requests > 0
    ? (stats.successful_requests / stats.total_requests * 100).toFixed(1) : "0.0";

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-xl font-bold" style={{ color: "var(--text)" }}>Dashboard</h2>
          <p className="text-sm mt-0.5" style={{ color: "var(--text-muted)" }}>
            Inference metrics and logs
            {lastUpdated && (
              <span className="ml-2" style={{ color: "var(--text-faint)" }}>
                · Updated {secondsAgo}s ago
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* Auto-refresh toggle */}
          <button
            onClick={() => setAutoRefresh((v) => !v)}
            title={autoRefresh ? "Disable auto-refresh" : "Enable auto-refresh (30s)"}
            className={clsx(
              "p-2 rounded-xl border transition-colors",
              autoRefresh ? "bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400 border-green-200 dark:border-green-800" : "hover:bg-[var(--surface-hover)]"
            )}
            style={!autoRefresh ? { borderColor: "var(--border)", color: "var(--text-muted)" } : undefined}
          >
            <RefreshCw size={15} className={clsx(autoRefresh && "animate-spin [animation-duration:3s]")} />
          </button>

          {/* Period selector */}
          <div
            className="flex gap-1 rounded-xl border p-1"
            style={{ background: "var(--surface)", borderColor: "var(--border)" }}
          >
            {[{ v: 1, l: "24h" }, { v: 7, l: "7d" }, { v: 30, l: "30d" }].map(({ v, l }) => (
              <button
                key={v}
                onClick={() => setDays(v)}
                className={clsx(
                  "px-4 py-1.5 rounded-lg text-xs font-semibold transition-all",
                  days === v ? "bg-brand text-white shadow" : "hover:bg-[var(--surface-hover)]"
                )}
                style={days !== v ? { color: "var(--text-muted)" } : undefined}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Stat cards — 6 cards */}
      {stats && (
        <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          <StatCard label="Total Requests" value={stats.total_requests.toLocaleString()} icon={Zap} accent="#6366f1" />
          <StatCard
            label="Success Rate"
            value={`${successRate}%`}
            sub={`${stats.successful_requests.toLocaleString()} ok`}
            icon={CheckCircle}
            accent={parseFloat(successRate) >= 95 ? "#10b981" : "#ef4444"}
          />
          <StatCard
            label="Error Rate"
            value={`${(stats.error_rate * 100).toFixed(1)}%`}
            sub={`${stats.error_requests} errors`}
            icon={AlertTriangle}
            accent={stats.error_rate > 0.05 ? "#ef4444" : "#10b981"}
          />
          <StatCard
            label="Avg Latency"
            value={`${stats.avg_latency_ms.toFixed(0)}ms`}
            sub={`p95: ${stats.p95_latency_ms.toFixed(0)}ms`}
            icon={Clock}
            accent="#f59e0b"
          />
          <StatCard
            label="Total Tokens"
            value={stats.total_tokens.toLocaleString()}
            sub={`${stats.active_conversations} active convs`}
            icon={Coins}
            accent="#10b981"
          />
          <StatCard
            label="Avg Tokens/Req"
            value={avgTokensPerRequest.toLocaleString()}
            sub="tokens per request"
            icon={Hash}
            accent="#8b5cf6"
          />
        </div>
      )}

      {loading && (
        <div className="flex items-center justify-center h-32 text-sm" style={{ color: "var(--text-muted)" }}>
          Loading metrics…
        </div>
      )}

      {!loading && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Latency with p95 + p99 */}
          <ChartCard title="Latency (ms)">
            {latency.length === 0 ? <EmptyChart /> : (
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={latency.map((p) => ({ ...p, ts: fmtTs(p.ts) }))}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="ts" tick={{ fill: "var(--text-faint)", fontSize: 11 }} />
                  <YAxis tick={{ fill: "var(--text-faint)", fontSize: 11 }} />
                  <Tooltip {...tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line dataKey="avg_ms" name="avg" stroke="#6366f1" strokeWidth={2} dot={false} />
                  <Line dataKey="p95_ms" name="p95" stroke="#f59e0b" strokeWidth={2} dot={false} strokeDasharray="4 2" />
                  <Line dataKey="p99_ms" name="p99" stroke="#ef4444" strokeWidth={1.5} dot={false} strokeDasharray="2 2" />
                </LineChart>
              </ResponsiveContainer>
            )}
          </ChartCard>

          {/* Success vs Errors stacked bar */}
          <ChartCard title="Success vs Errors">
            {throughput.length === 0 ? <EmptyChart /> : (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={throughput.map((p) => ({
                  ts: fmtTs(p.ts),
                  success: p.requests - p.errors,
                  errors: p.errors,
                }))}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="ts" tick={{ fill: "var(--text-faint)", fontSize: 11 }} />
                  <YAxis tick={{ fill: "var(--text-faint)", fontSize: 11 }} />
                  <Tooltip {...tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="success" name="success" stackId="a" fill="#10b981" radius={[0, 0, 0, 0]} />
                  <Bar dataKey="errors" name="errors" stackId="a" fill="#ef4444" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </ChartCard>

          {/* Error rate over time */}
          <ChartCard title="Error Rate Over Time">
            {throughput.length === 0 ? <EmptyChart /> : (
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={throughput.map((p) => ({
                  ts: fmtTs(p.ts),
                  error_pct: p.requests > 0 ? parseFloat((p.errors / p.requests * 100).toFixed(1)) : 0,
                }))}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="ts" tick={{ fill: "var(--text-faint)", fontSize: 11 }} />
                  <YAxis tick={{ fill: "var(--text-faint)", fontSize: 11 }} unit="%" />
                  <Tooltip {...tooltipStyle} formatter={(v: number) => [`${v}%`, "error rate"]} />
                  <Line dataKey="error_pct" name="error %" stroke="#ef4444" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </ChartCard>

          {/* Throughput */}
          <ChartCard title="Throughput (requests)">
            {throughput.length === 0 ? <EmptyChart /> : (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={throughput.map((p) => ({ ...p, ts: fmtTs(p.ts) }))}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="ts" tick={{ fill: "var(--text-faint)", fontSize: 11 }} />
                  <YAxis tick={{ fill: "var(--text-faint)", fontSize: 11 }} />
                  <Tooltip {...tooltipStyle} />
                  <Bar dataKey="requests" name="requests" fill="#6366f1" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </ChartCard>

          {/* Provider breakdown */}
          <ChartCard title="By Provider">
            {providers.length === 0 ? <EmptyChart /> : (
              <div className="flex items-center gap-6">
                <ResponsiveContainer width="50%" height={180}>
                  <PieChart>
                    <Pie data={providers} dataKey="requests" nameKey="provider" cx="50%" cy="50%" innerRadius={45} outerRadius={75}>
                      {providers.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                    </Pie>
                    <Tooltip {...tooltipStyle} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="space-y-3 flex-1">
                  {providers.map((p, i) => (
                    <div key={p.provider} className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-2.5 h-2.5 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />
                        <span className="text-sm capitalize" style={{ color: "var(--text)" }}>{p.provider}</span>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-semibold" style={{ color: "var(--text)" }}>{p.requests}</p>
                        <p className="text-xs" style={{ color: "var(--text-faint)" }}>{p.avg_latency_ms.toFixed(0)}ms</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </ChartCard>

          {/* Model breakdown */}
          <ChartCard title="By Model">
            {models.length === 0 ? <EmptyChart /> : (
              <div className="space-y-2">
                {models.slice(0, 6).map((m, i) => {
                  const maxReqs = models[0].requests;
                  const pct = Math.round(m.requests / maxReqs * 100);
                  return (
                    <div key={m.model}>
                      <div className="flex items-center justify-between mb-0.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-mono truncate" style={{ color: "var(--text)", maxWidth: 160 }}>{m.model}</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full font-medium capitalize flex-shrink-0"
                            style={{ background: COLORS[i % COLORS.length] + "20", color: COLORS[i % COLORS.length] }}>
                            {m.provider}
                          </span>
                        </div>
                        <span className="text-xs font-semibold ml-2 flex-shrink-0" style={{ color: "var(--text)" }}>{m.requests}</span>
                      </div>
                      <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--surface-hover)" }}>
                        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: COLORS[i % COLORS.length] }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </ChartCard>

          {/* Token usage */}
          <ChartCard title="Token Usage">
            {throughput.length === 0 ? <EmptyChart /> : (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={throughput.map((p) => ({ ...p, ts: fmtTs(p.ts) }))}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="ts" tick={{ fill: "var(--text-faint)", fontSize: 11 }} />
                  <YAxis tick={{ fill: "var(--text-faint)", fontSize: 11 }} />
                  <Tooltip {...tooltipStyle} />
                  <Bar dataKey="tokens" name="tokens" fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </ChartCard>
        </div>
      )}

      {/* Logs table */}
      {!loading && (
        <div
          className="rounded-2xl border overflow-hidden"
          style={{ background: "var(--surface)", borderColor: "var(--border)" }}
        >
          {/* Table header + filters */}
          <div className="px-5 py-4 border-b flex items-center justify-between flex-wrap gap-3" style={{ borderColor: "var(--border)" }}>
            <h3 className="text-sm font-semibold" style={{ color: "var(--text)" }}>Recent Inference Logs</h3>
            <div className="flex items-center gap-2">
              {/* Provider filter */}
              <div className="relative">
                <select
                  value={logProvider}
                  onChange={(e) => setLogProvider(e.target.value)}
                  className="text-xs pl-3 pr-7 py-1.5 rounded-lg border appearance-none cursor-pointer"
                  style={{ background: "var(--surface-hover)", borderColor: "var(--border)", color: "var(--text-muted)" }}
                >
                  <option value="">All providers</option>
                  <option value="anthropic">Anthropic</option>
                  <option value="openai">OpenAI</option>
                  <option value="gemini">Gemini</option>
                </select>
                <ChevronDown size={11} className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: "var(--text-faint)" }} />
              </div>
              {/* Status filter */}
              <div className="relative">
                <select
                  value={logStatus}
                  onChange={(e) => setLogStatus(e.target.value)}
                  className="text-xs pl-3 pr-7 py-1.5 rounded-lg border appearance-none cursor-pointer"
                  style={{ background: "var(--surface-hover)", borderColor: "var(--border)", color: "var(--text-muted)" }}
                >
                  <option value="">All statuses</option>
                  <option value="success">Success</option>
                  <option value="error">Error</option>
                  <option value="cancelled">Cancelled</option>
                </select>
                <ChevronDown size={11} className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: "var(--text-faint)" }} />
              </div>
            </div>
          </div>

          {logs.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm" style={{ color: "var(--text-faint)" }}>
              No logs match the current filters.
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b" style={{ borderColor: "var(--border)" }}>
                      <th className="w-6 px-3 py-3" />
                      {["Provider", "Model", "Status", "Latency", "Tokens", "Time"].map((h) => (
                        <th key={h} className="text-left px-4 py-3 text-[11px] uppercase tracking-wider font-semibold"
                          style={{ color: "var(--text-faint)" }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {logs.map((log) => (
                      <>
                        <tr
                          key={log.id}
                          onClick={() => setExpandedLogId(expandedLogId === log.id ? null : log.id)}
                          className="border-b transition-colors hover:bg-[var(--surface-hover)] cursor-pointer"
                          style={{ borderColor: "var(--border)" }}
                        >
                          <td className="px-3 py-3">
                            {expandedLogId === log.id
                              ? <ChevronDown size={12} style={{ color: "var(--text-faint)" }} />
                              : <ChevronRight size={12} style={{ color: "var(--text-faint)" }} />}
                          </td>
                          <td className="px-4 py-3 capitalize font-medium" style={{ color: "var(--text)" }}>{log.provider}</td>
                          <td className="px-4 py-3 font-mono" style={{ color: "var(--text-muted)" }}>{log.model}</td>
                          <td className="px-4 py-3">
                            <span className={clsx(
                              "px-2 py-0.5 rounded-full text-xs font-medium",
                              log.status === "success" ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400" :
                              log.status === "error" ? "bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400" :
                              "bg-gray-100 text-gray-500 dark:bg-zinc-800 dark:text-zinc-400"
                            )}>{log.status}</span>
                          </td>
                          <td className="px-4 py-3" style={{ color: "var(--text)" }}>
                            {log.latency_ms != null ? `${log.latency_ms.toFixed(0)}ms` : "—"}
                          </td>
                          <td className="px-4 py-3" style={{ color: "var(--text)" }}>
                            {log.total_tokens != null ? log.total_tokens.toLocaleString() : "—"}
                          </td>
                          <td className="px-4 py-3" style={{ color: "var(--text-faint)" }}>{fmtTs(log.created_at)}</td>
                        </tr>
                        {expandedLogId === log.id && (
                          <tr key={`${log.id}-expanded`} style={{ borderColor: "var(--border)" }} className="border-b">
                            <td colSpan={7} className="px-5 py-3">
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                {log.input_preview && (
                                  <div>
                                    <p className="text-[10px] uppercase tracking-wider font-semibold mb-1" style={{ color: "var(--text-faint)" }}>Input</p>
                                    <p className="text-xs font-mono p-2 rounded-lg leading-relaxed" style={{ background: "var(--surface-hover)", color: "var(--text-muted)" }}>
                                      {log.input_preview}
                                    </p>
                                  </div>
                                )}
                                {log.output_preview && (
                                  <div>
                                    <p className="text-[10px] uppercase tracking-wider font-semibold mb-1" style={{ color: "var(--text-faint)" }}>Output</p>
                                    <p className="text-xs font-mono p-2 rounded-lg leading-relaxed" style={{ background: "var(--surface-hover)", color: "var(--text-muted)" }}>
                                      {log.output_preview}
                                    </p>
                                  </div>
                                )}
                                {!log.input_preview && !log.output_preview && (
                                  <p className="text-xs" style={{ color: "var(--text-faint)" }}>No preview available.</p>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Load more */}
              {logs.length >= logLimit && logLimit < 200 && (
                <div className="px-5 py-3 border-t" style={{ borderColor: "var(--border)" }}>
                  <button
                    onClick={() => setLogLimit((l) => Math.min(l + 20, 200))}
                    className="text-xs px-4 py-1.5 rounded-lg border transition-colors hover:bg-[var(--surface-hover)]"
                    style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}
                  >
                    Load more
                  </button>
                  <span className="ml-3 text-xs" style={{ color: "var(--text-faint)" }}>Showing {logs.length} logs</span>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
