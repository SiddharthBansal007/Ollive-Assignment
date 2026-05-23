"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { MessageSquare, Trash2, ExternalLink, Clock, Coins } from "lucide-react";
import { listConversations, deleteConversation } from "@/lib/api";
import type { Conversation } from "@/lib/types";
import { clsx } from "clsx";

export default function ConversationList() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    const data = await listConversations();
    setConversations(data);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const notify = () => window.dispatchEvent(new CustomEvent("conversations-changed"));

  const handleDelete = async (id: string) => {
    await deleteConversation(id);
    setConversations((prev) => prev.filter((c) => c.id !== id));
    notify();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 text-sm" style={{ color: "var(--text-muted)" }}>
        Loading…
      </div>
    );
  }

  if (conversations.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-64 text-center">
        <MessageSquare size={40} className="mb-3" style={{ color: "var(--text-faint)" }} />
        <p className="font-medium" style={{ color: "var(--text)" }}>No conversations yet</p>
        <p className="text-sm mt-1" style={{ color: "var(--text-muted)" }}>Start a new chat to get going</p>
        <Link
          href="/chat"
          className="mt-4 px-4 py-2 bg-brand rounded-xl text-sm text-white hover:bg-brand-hover transition-colors"
        >
          New Chat
        </Link>
      </div>
    );
  }

  const statusStyle = (s: string) => {
    if (s === "active") return "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400";
    if (s === "cancelled") return "bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400";
    return "bg-gray-100 text-gray-500 dark:bg-zinc-800 dark:text-zinc-400";
  };

  return (
    <div className="space-y-3">
      {conversations.map((c) => (
        <div
          key={c.id}
          className="rounded-2xl border p-4 transition-all hover:shadow-md group"
          style={{
            background: "var(--surface)",
            borderColor: "var(--border)",
            boxShadow: "var(--shadow)",
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className={clsx("text-xs px-2 py-0.5 rounded-full font-medium", statusStyle(c.status))}>
                  {c.status}
                </span>
                <span className="text-xs capitalize" style={{ color: "var(--text-muted)" }}>{c.provider}</span>
                <span style={{ color: "var(--text-faint)" }}>·</span>
                <span className="text-xs font-mono" style={{ color: "var(--text-muted)" }}>{c.model}</span>
              </div>
              <h3 className="text-sm font-medium mt-1.5 truncate" style={{ color: "var(--text)" }}>{c.title}</h3>
              <div className="flex items-center gap-4 mt-2 text-xs" style={{ color: "var(--text-faint)" }}>
                <span className="flex items-center gap-1"><MessageSquare size={11} /> {c.message_count} messages</span>
                <span className="flex items-center gap-1"><Coins size={11} /> {c.total_tokens.toLocaleString()} tokens</span>
                <span className="flex items-center gap-1">
                  <Clock size={11} /> {formatDistanceToNow(new Date(c.updated_at), { addSuffix: true })}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-shrink-0">
              <Link
                href={`/chat/${c.id}`}
                className="p-1.5 rounded-lg transition-colors"
                style={{ color: "var(--text-faint)" }}
                title="Open"
              >
                <ExternalLink size={14} />
              </Link>
              <button
                onClick={() => handleDelete(c.id)}
                className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 text-red-400 transition-colors"
                title="Delete"
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
