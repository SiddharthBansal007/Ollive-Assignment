"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useEffect } from "react";
import {
  MessageSquare, BarChart2, PlusCircle, Trash2,
  History, Sun, Moon, ChevronDown,
} from "lucide-react";
import { listConversations, deleteConversation } from "@/lib/api";
import type { Conversation } from "@/lib/types";
import { useTheme } from "./ThemeProvider";
import { clsx } from "clsx";

interface Props {
  onNewChat: () => void;
  activeId?: string;
  refreshTrigger?: number;
}

function NavItem({
  href, icon: Icon, label, active,
}: {
  href: string; icon: React.ElementType; label: string; active: boolean;
}) {
  return (
    <Link
      href={href}
      className={clsx(
        "flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium transition-all",
        active
          ? "bg-brand-light text-brand dark:bg-[#1e1e2e] dark:text-brand"
          : "text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
      )}
    >
      <Icon size={17} />
      {label}
    </Link>
  );
}

export default function Sidebar({ onNewChat, activeId, refreshTrigger }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggle } = useTheme();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [showAll, setShowAll] = useState(false);

  const load = async () => {
    try {
      const data = await listConversations();
      setConversations(data);
    } catch { /* silently fail */ }
  };

  useEffect(() => { load(); }, [refreshTrigger]);
  useEffect(() => {
    const interval = setInterval(load, 10_000);
    // Listen for cross-component mutations (delete/cancel from History page)
    window.addEventListener("conversations-changed", load);
    return () => {
      clearInterval(interval);
      window.removeEventListener("conversations-changed", load);
    };
  }, []);

  const handleCancel = async (e: React.MouseEvent, id: string) => {
    e.preventDefault(); e.stopPropagation();
    await cancelConversation(id); load();
  };

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.preventDefault(); e.stopPropagation();
    await deleteConversation(id); load();
    if (activeId === id) router.push("/chat");
  };

  const visible = showAll ? conversations : conversations.slice(0, 5);

  return (
    <aside
      className="w-64 flex flex-col h-full border-r"
      style={{
        background: "var(--sidebar)",
        borderColor: "var(--sidebar-border)",
      }}
    >
      {/* Logo */}
      <div className="px-5 py-5 flex items-center gap-2.5">
        <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-green-400 to-green-600 flex items-center justify-center shadow-md">
          <span className="text-white text-base">🫒</span>
        </div>
        <div>
          <span className="text-[15px] font-bold text-[var(--text)] tracking-tight">Ollive</span>
        </div>
      </div>

      {/* New Chat button */}
      <div className="px-3 mb-2">
        <button
          onClick={onNewChat}
          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-brand hover:bg-brand-hover text-white transition-colors shadow-sm"
        >
          <PlusCircle size={16} />
          New Chat
        </button>
      </div>

      {/* Navigation */}
      <nav className="px-3 space-y-0.5 mb-2">
        <NavItem href="/chat" icon={MessageSquare} label="AI Chat" active={pathname.startsWith("/chat")} />
        <NavItem href="/conversations" icon={History} label="History" active={pathname === "/conversations"} />
        <NavItem href="/dashboard" icon={BarChart2} label="Dashboard" active={pathname === "/dashboard"} />
      </nav>

      <div className="mx-4 border-t" style={{ borderColor: "var(--border)" }} />

      {/* Recent Chats */}
      <div className="flex-1 overflow-y-auto px-3 py-3">
        {conversations.length > 0 && (
          <p className="text-[11px] uppercase tracking-widest font-semibold px-2 mb-2"
            style={{ color: "var(--text-faint)" }}>
            Recent Chat
          </p>
        )}
        <div className="space-y-0.5">
          {visible.map((c) => (
            <div
              key={c.id}
              className={clsx(
                "group flex items-center gap-2 px-2 py-2 rounded-xl cursor-pointer transition-colors",
                activeId === c.id
                  ? "bg-[var(--surface-active)]"
                  : "hover:bg-[var(--surface-hover)]"
              )}
            >
              <Link href={`/chat/${c.id}`} className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <MessageSquare size={13} style={{ color: "var(--text-faint)", flexShrink: 0 }} />
                  <span className="text-sm truncate" style={{ color: "var(--text)" }}>
                    {c.title}
                  </span>
                </div>
                <p className="text-xs mt-0.5 pl-5" style={{ color: "var(--text-faint)" }}>
                  {new Date(c.updated_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </p>
              </Link>
              <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                <button
                  onClick={(e) => handleDelete(e, c.id)}
                  className="p-1 rounded-lg hover:bg-[var(--surface-hover)] text-[var(--text-faint)] hover:text-[var(--text)]"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
          ))}
        </div>

        {conversations.length > 5 && (
          <button
            onClick={() => setShowAll(!showAll)}
            className="w-full mt-2 py-1.5 text-xs rounded-xl border transition-colors flex items-center justify-center gap-1"
            style={{
              color: "var(--text-muted)",
              borderColor: "var(--border)",
              background: "var(--surface)",
            }}
          >
            {showAll ? "Show Less" : `Show More (${conversations.length - 5})`}
            <ChevronDown size={12} className={clsx("transition-transform", showAll && "rotate-180")} />
          </button>
        )}
      </div>

      {/* Bottom section */}
      <div className="px-3 pb-4 space-y-0.5">
        <div className="mx-1 mb-2 border-t" style={{ borderColor: "var(--border)" }} />
        {/* Theme toggle */}
        <div className="flex items-center gap-2 mt-3 p-1 rounded-2xl border"
          style={{ borderColor: "var(--border)", background: "var(--surface)" }}>
          <button
            onClick={() => theme === "dark" && toggle()}
            className={clsx(
              "flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-xl text-xs font-medium transition-all",
              theme === "light"
                ? "bg-white dark:bg-zinc-700 shadow text-[var(--text)]"
                : "text-[var(--text-faint)] hover:text-[var(--text)]"
            )}
          >
            <Sun size={13} /> Light
          </button>
          <button
            onClick={() => theme === "light" && toggle()}
            className={clsx(
              "flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-xl text-xs font-medium transition-all",
              theme === "dark"
                ? "bg-zinc-800 shadow text-white"
                : "text-[var(--text-faint)] hover:text-[var(--text)]"
            )}
          >
            <Moon size={13} /> Dark
          </button>
        </div>
      </div>
    </aside>
  );
}
