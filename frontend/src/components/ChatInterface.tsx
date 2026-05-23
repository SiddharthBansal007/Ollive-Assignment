"use client";

import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import {
  Send, Square, Bot, User, AlertCircle, Shield,
  ChevronDown, Zap, BarChart2, Globe, Cpu, X,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  createConversation, getMessages, getConversation,
  streamMessage, getProviders,
} from "@/lib/api";
import type { Message, Conversation, ProviderInfo } from "@/lib/types";
import { clsx } from "clsx";

interface Props {
  conversationId?: string;
  onConversationCreated?: (id: string) => void;
}

const FEATURE_CARDS = [
  {
    icon: Globe,
    color: "bg-blue-100 text-blue-600 dark:bg-blue-900/40 dark:text-blue-400",
    title: "Multi-Provider",
    desc: "Switch between Claude, GPT-4, and Gemini in one click.",
  },
  {
    icon: Zap,
    color: "bg-amber-100 text-amber-600 dark:bg-amber-900/40 dark:text-amber-400",
    title: "Real-time Logging",
    desc: "Every inference is captured — latency, tokens, and status.",
  },
  {
    icon: BarChart2,
    color: "bg-pink-100 text-pink-600 dark:bg-pink-900/40 dark:text-pink-400",
    title: "Analytics Dashboard",
    desc: "Live charts for throughput, latency p95, and error rates.",
  },
];

export default function ChatInterface({ conversationId, onConversationCreated }: Props) {
  const router = useRouter();
  const [messages, setMessages] = useState<Message[]>([]);
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [selectedProvider, setSelectedProvider] = useState("anthropic");
  const [selectedModel, setSelectedModel] = useState("");
  const [showProviderMenu, setShowProviderMenu] = useState(false);
  const [showSwitchWarning, setShowSwitchWarning] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const providerMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getProviders().then((ps) => {
      setProviders(ps);
      const available = ps.find((p) => p.available);
      if (available) {
        setSelectedProvider(available.provider);
        setSelectedModel(available.default_model ?? available.models[0]);
      }
    });
  }, []);

  useEffect(() => {
    // Fires when the user navigates to a different conversation via sidebar/link
    abortRef.current?.abort();
    abortRef.current = null;
    setStreamingContent("");
    setStreaming(false);
    setInput("");
    setError(null);
    setShowProviderMenu(false);
    setShowSwitchWarning(false);

    if (!conversationId) {
      setMessages([]); setConversation(null);
      return;
    }
    Promise.all([getConversation(conversationId), getMessages(conversationId)]).then(
      ([conv, msgs]) => { setConversation(conv); setMessages(msgs); }
    );
  }, [conversationId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingContent]);

  // Auto-resize textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 160) + "px";
  }, [input]);

  // Close provider menu on outside click
  useEffect(() => {
    if (!showProviderMenu) return;
    const handler = (e: MouseEvent) => {
      if (providerMenuRef.current && !providerMenuRef.current.contains(e.target as Node)) {
        setShowProviderMenu(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [showProviderMenu]);

  const handleStop = () => abortRef.current?.abort();

  const handleSubmit = useCallback(async () => {
    const content = input.trim();
    if (!content || streaming) return;
    setInput(""); setError(null); setStreamingContent("");

    const tempUserMsg: Message = {
      id: crypto.randomUUID(), conversation_id: conversationId ?? "",
      role: "user", content, pii_detected: false, pii_types: null,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, tempUserMsg]);
    setStreaming(true);

    try {
      let activeConvId = conversationId;
      if (!activeConvId) {
        const conv = await createConversation(selectedProvider, selectedModel);
        activeConvId = conv.id;
        setConversation(conv);
        onConversationCreated?.(conv.id);
      }

      const abort = new AbortController();
      abortRef.current = abort;
      let accumulated = "";

      for await (const event of streamMessage(activeConvId, content, abort.signal)) {
        if (event.type === "token") {
          accumulated += event.content;
          setStreamingContent(accumulated);
        } else if (event.type === "done") {
          const assistantMsg: Message = {
            id: event.message_id, conversation_id: activeConvId,
            role: "assistant", content: accumulated,
            pii_detected: false, pii_types: null,
            created_at: new Date().toISOString(),
          };
          setMessages((prev) => [...prev, assistantMsg]);
          setStreamingContent("");
          // Refresh conversation to get updated title + token count
          getConversation(activeConvId).then(setConversation);
        } else if (event.type === "error") {
          setError(event.message);
        }
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name !== "AbortError") setError(err.message);
    } finally {
      setStreaming(false); setStreamingContent("");
    }
  }, [input, streaming, conversationId, selectedProvider, selectedModel, onConversationCreated, router]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSubmit(); }
  };

  const availableProviders = providers.filter((p) => p.available);
  // Disabled when a conversation exists and is no longer active (cancelled/completed)
  const isDisabled = !!conversation && conversation.status !== "active";
  const isEmpty = messages.length === 0 && !streamingContent;

  return (
    <div className="flex flex-col h-full" style={{ background: "var(--bg)" }}>
      {/* Header */}
      <div
        className="flex items-center justify-between px-6 py-3 border-b"
        style={{ background: "var(--surface)", borderColor: "var(--border)" }}
      >
        <div className="min-w-0">
          <h1 className="text-sm font-semibold truncate max-w-xs" style={{ color: "var(--text)" }}>
            {conversation?.title ?? "AI Chat"}
          </h1>
          {conversation && (
            <p className="text-xs" style={{ color: "var(--text-faint)" }}>
              {conversation.message_count} messages · {conversation.total_tokens.toLocaleString()} tokens
            </p>
          )}
        </div>

        <div className="flex items-center gap-3">
          {conversation && (
            <span className={clsx(
              "text-xs px-2.5 py-1 rounded-full font-medium",
              conversation.status === "active" ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400" :
              conversation.status === "cancelled" ? "bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400" :
              "bg-gray-100 text-gray-500 dark:bg-zinc-800 dark:text-zinc-400"
            )}>
              {conversation.status}
            </span>
          )}
        </div>
      </div>

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto dot-bg">
        {isEmpty ? (
          /* ── Welcome splash ── */
          <div className="flex flex-col items-center justify-center h-full px-6 text-center">
            {/* 3D sphere */}
            <div className="mb-8 relative">
              <div
                className="w-28 h-28 rounded-full"
                style={{
                  background: "radial-gradient(circle at 35% 30%, #86efac, #22c55e 45%, #15803d 80%)",
                  boxShadow: "0 0 50px rgba(34,197,94,0.35), 0 0 100px rgba(34,197,94,0.15), inset 0 -8px 20px rgba(0,0,0,0.2)",
                }}
              />
              <div
                className="absolute inset-0 rounded-full"
                style={{
                  background: "radial-gradient(circle at 30% 25%, rgba(255,255,255,0.55) 0%, transparent 50%)",
                }}
              />
            </div>

            <h2 className="text-3xl font-bold mb-2" style={{ color: "var(--text)" }}>
              Welcome to Ollive
            </h2>
            <p className="text-base mb-10 max-w-sm" style={{ color: "var(--text-muted)" }}>
              Multi-provider chatbot with real-time inference logging. Not sure where to start?
            </p>

            {/* Feature cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 max-w-4xl w-full">
              {FEATURE_CARDS.map((card) => (
                <button
                  key={card.title}
                  onClick={() => {
                    setInput(`Tell me about ${card.title}`);
                    textareaRef.current?.focus();
                  }}
                  className="text-left p-5 rounded-2xl border transition-all hover:shadow-md group"
                  style={{
                    background: "var(--surface)",
                    borderColor: "var(--border)",
                    boxShadow: "var(--shadow)",
                  }}
                >
                  <div className={clsx("w-10 h-10 rounded-xl flex items-center justify-center mb-3", card.color)}>
                    <card.icon size={20} />
                  </div>
                  <p className="font-semibold text-sm mb-1" style={{ color: "var(--text)" }}>{card.title}</p>
                  <p className="text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>{card.desc}</p>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="px-6 py-6 space-y-6 max-w-5xl mx-auto">
            {messages.map((msg) => <MessageBubble key={msg.id} message={msg} />)}

            {/* Streaming bubble */}
            {streamingContent && (
              <div className="flex gap-3">
                <div className="w-8 h-8 rounded-full bg-brand/10 flex items-center justify-center flex-shrink-0 border border-brand/20">
                  <Bot size={15} className="text-brand" />
                </div>
                <div
                  className="flex-1 rounded-2xl rounded-tl-sm px-4 py-3 border max-w-4xl"
                  style={{ background: "var(--surface)", borderColor: "var(--border)" }}
                >
                  <MarkdownContent content={streamingContent} />
                  <span className="inline-block w-0.5 h-4 bg-brand ml-0.5 animate-pulse" />
                </div>
              </div>
            )}

            {streaming && !streamingContent && (
              <ThinkingIndicator model={conversation?.model ?? selectedModel} />
            )}

            {error && (
              <div className="flex items-center gap-2 text-sm px-4 py-3 rounded-xl bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400">
                <AlertCircle size={15} /> {error}
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* Input bar */}
      <div className="px-6 pb-6 pt-3" style={{ background: "var(--bg)" }}>
        {isDisabled && (
          <p className="text-center text-xs mb-2" style={{ color: "var(--text-faint)" }}>
            This conversation is {conversation?.status}. Start a new chat to continue.
          </p>
        )}
        <div
          className="rounded-2xl border-2 transition-colors"
          style={{
            background: "var(--surface)",
            borderColor: isDisabled ? "var(--border)" : "var(--input-border)",
            boxShadow: isDisabled ? "none" : "0 0 0 4px rgba(99,102,241,0.08)",
          }}
        >
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={isDisabled ? "Conversation ended" : "Ask me anything…"}
            disabled={isDisabled}
            rows={1}
            className="w-full bg-transparent px-5 pt-4 pb-2 text-sm resize-none outline-none disabled:opacity-40"
            style={{ color: "var(--text)", minHeight: "2.5rem", maxHeight: "10rem" }}
          />

          {/* Toolbar */}
          <div className="flex items-center justify-between px-4 pb-3">
            <div className="flex items-center gap-3 text-xs" style={{ color: "var(--text-faint)" }}>
              <VoiceButton onTranscript={(t) => setInput((prev) => prev + t)} disabled={isDisabled} />

              {/* Provider / model switcher */}
              <div className="relative" ref={providerMenuRef}>
                <button
                  onClick={() => {
                    if (conversation || conversationId) {
                      setShowSwitchWarning(true);
                    } else {
                      setShowProviderMenu((v) => !v);
                    }
                  }}
                  disabled={isDisabled}
                  title="Switch provider / model"
                  className="flex items-center gap-1.5 hover:text-[var(--text-muted)] transition-colors disabled:opacity-40"
                >
                  <Cpu size={14} />
                  <span className="capitalize">{selectedProvider}</span>
                  <span style={{ color: "var(--text-faint)" }}>·</span>
                  <span className="max-w-[100px] truncate">{selectedModel}</span>
                  <ChevronDown size={11} />
                </button>

                {/* Dropdown — only for new chats */}
                {showProviderMenu && !conversationId && (
                  <div
                    className="absolute left-0 bottom-full mb-2 w-64 rounded-2xl border shadow-lg z-50 overflow-hidden"
                    style={{ background: "var(--surface)", borderColor: "var(--border)", boxShadow: "var(--shadow-md)" }}
                  >
                    {availableProviders.map((p) => (
                      <div key={p.provider}>
                        <p className="text-[11px] uppercase tracking-wider px-4 pt-3 pb-1 font-semibold"
                          style={{ color: "var(--text-faint)" }}>{p.provider}</p>
                        {p.models.map((m) => (
                          <button
                            key={m}
                            onClick={() => { setSelectedProvider(p.provider); setSelectedModel(m); setShowProviderMenu(false); }}
                            className={clsx(
                              "w-full text-left px-4 py-2 text-sm transition-colors",
                              selectedModel === m && selectedProvider === p.provider
                                ? "text-brand font-semibold bg-[var(--surface-active)]"
                                : "hover:bg-[var(--surface-hover)]"
                            )}
                            style={{ color: selectedModel === m && selectedProvider === p.provider ? undefined : "var(--text)" }}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    ))}
                    {availableProviders.length === 0 && (
                      <p className="px-4 py-4 text-sm" style={{ color: "var(--text-muted)" }}>
                        No providers configured. Add an API key in .env
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs" style={{ color: "var(--text-faint)" }}>
                {input.length}/1500
              </span>
              {streaming ? (
                <button
                  onClick={handleStop}
                  className="p-2 rounded-xl bg-red-100 dark:bg-red-900/30 text-red-500 hover:bg-red-200 dark:hover:bg-red-800/40 transition-colors"
                >
                  <Square size={15} />
                </button>
              ) : (
                <button
                  onClick={handleSubmit}
                  disabled={!input.trim() || isDisabled}
                  className="p-2 rounded-xl bg-brand hover:bg-brand-hover text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Send size={15} />
                </button>
              )}
            </div>
          </div>
        </div>
        <p className="text-center text-xs mt-2" style={{ color: "var(--text-faint)" }}>
          Ollive may display inaccurate info — always verify important responses.
        </p>
      </div>

      {/* Switch-provider warning modal */}
      {showSwitchWarning && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.45)" }}
          onClick={() => setShowSwitchWarning(false)}
        >
          <div
            className="rounded-2xl border p-6 max-w-sm w-full mx-4 shadow-xl"
            style={{ background: "var(--surface)", borderColor: "var(--border)", boxShadow: "var(--shadow-md)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between mb-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center text-amber-600 dark:text-amber-400">
                <Cpu size={18} />
              </div>
              <button onClick={() => setShowSwitchWarning(false)} style={{ color: "var(--text-faint)" }}>
                <X size={16} />
              </button>
            </div>
            <h3 className="text-sm font-semibold mb-1" style={{ color: "var(--text)" }}>
              Switch to another conversation
            </h3>
            <p className="text-xs leading-relaxed mb-4" style={{ color: "var(--text-muted)" }}>
              This conversation is already using <span className="font-semibold capitalize">{conversation?.provider}</span> · <span className="font-mono">{conversation?.model}</span>.
              Providers can&apos;t be switched mid-conversation. Start a new chat to use a different provider or model.
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => setShowSwitchWarning(false)}
                className="flex-1 py-2 rounded-xl border text-sm transition-colors"
                style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}
              >
                Stay here
              </button>
              <button
                onClick={() => { setShowSwitchWarning(false); router.push("/chat"); }}
                className="flex-1 py-2 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-semibold transition-colors"
              >
                New chat
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const THINKING_STEPS = [
  "Reading your message…",
  "Thinking…",
  "Working on a response…",
  "Almost there…",
];

function ThinkingIndicator({ model }: { model: string }) {
  const [step, setStep] = useState(0);
  const [dots, setDots] = useState(1);

  useEffect(() => {
    const stepTimer = setInterval(() => {
      setStep((s) => Math.min(s + 1, THINKING_STEPS.length - 1));
    }, 1800);
    return () => clearInterval(stepTimer);
  }, []);

  useEffect(() => {
    const dotTimer = setInterval(() => setDots((d) => (d % 3) + 1), 500);
    return () => clearInterval(dotTimer);
  }, []);

  return (
    <div className="flex gap-3 items-start">
      {/* Pulsing avatar */}
      <div className="relative flex-shrink-0">
        <div className="w-8 h-8 rounded-full bg-brand/10 border border-brand/20 flex items-center justify-center">
          <Bot size={15} className="text-brand" />
        </div>
        <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-brand animate-ping opacity-75" />
        <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-brand" />
      </div>

      {/* Card */}
      <div
        className="rounded-2xl rounded-tl-sm border px-4 py-3 min-w-[200px]"
        style={{ background: "var(--surface)", borderColor: "var(--border)" }}
      >
        {/* Status row */}
        <div className="flex items-center gap-2 mb-2.5">
          <span className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
            {THINKING_STEPS[step]}{"·".repeat(dots)}
          </span>
        </div>

        {/* Animated shimmer bars */}
        <div className="space-y-2">
          <div className="h-2 rounded-full overflow-hidden" style={{ background: "var(--surface-hover)", width: "85%" }}>
            <div className="h-full rounded-full bg-gradient-to-r from-brand/20 via-brand/60 to-brand/20 animate-[shimmer_1.5s_ease-in-out_infinite]"
              style={{ backgroundSize: "200% 100%", animation: "shimmer 1.5s ease-in-out infinite" }} />
          </div>
          <div className="h-2 rounded-full overflow-hidden" style={{ background: "var(--surface-hover)", width: "65%" }}>
            <div className="h-full rounded-full bg-gradient-to-r from-brand/20 via-brand/60 to-brand/20"
              style={{ backgroundSize: "200% 100%", animation: "shimmer 1.5s ease-in-out 0.3s infinite" }} />
          </div>
          <div className="h-2 rounded-full overflow-hidden" style={{ background: "var(--surface-hover)", width: "75%" }}>
            <div className="h-full rounded-full bg-gradient-to-r from-brand/20 via-brand/60 to-brand/20"
              style={{ backgroundSize: "200% 100%", animation: "shimmer 1.5s ease-in-out 0.6s infinite" }} />
          </div>
        </div>

        {/* Model badge */}
        <div className="flex items-center gap-1.5 mt-3">
          <span className="w-1.5 h-1.5 rounded-full bg-brand animate-pulse" />
          <span className="text-[11px] font-mono" style={{ color: "var(--text-faint)" }}>{model}</span>
        </div>
      </div>
    </div>
  );
}

function VoiceButton({ onTranscript, disabled }: { onTranscript: (t: string) => void; disabled: boolean }) {
  const [listening, setListening] = useState(false);
  const recRef = useRef<SpeechRecognition | null>(null);

  const toggle = () => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return;

    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }

    const rec: SpeechRecognition = new SR();
    rec.lang = "en-US";
    rec.continuous = false;
    rec.interimResults = false;
    rec.onresult = (e: SpeechRecognitionEvent) => {
      const text = e.results[0][0].transcript;
      onTranscript(text + " ");
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.start();
    recRef.current = rec;
    setListening(true);
  };

  const SR = typeof window !== "undefined" && ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
  if (!SR) return null;

  return (
    <button
      onClick={toggle}
      disabled={disabled}
      title={listening ? "Stop recording" : "Voice message"}
      className={clsx(
        "flex items-center gap-1.5 transition-colors",
        listening ? "text-red-500" : "hover:text-[var(--text-muted)]"
      )}
    >
      <span className={clsx("text-base", listening && "animate-pulse")}>🎙</span>
      <span>{listening ? "Listening…" : "Voice"}</span>
    </button>
  );
}

function MarkdownContent({ content }: { content: string }) {
  return (
    <div className="text-sm leading-relaxed space-y-2" style={{ color: "var(--text)", wordBreak: "break-word" }}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => <h1 className="text-lg font-bold mt-4 mb-2" style={{ color: "var(--text)" }}>{children}</h1>,
          h2: ({ children }) => <h2 className="text-base font-bold mt-3 mb-1.5" style={{ color: "var(--text)" }}>{children}</h2>,
          h3: ({ children }) => <h3 className="text-sm font-semibold mt-2 mb-1" style={{ color: "var(--text)" }}>{children}</h3>,
          p: ({ children }) => <p className="leading-7" style={{ color: "var(--text)" }}>{children}</p>,
          ul: ({ children }) => <ul className="list-disc pl-5 space-y-1">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal pl-5 space-y-1">{children}</ol>,
          li: ({ children }) => <li className="leading-6" style={{ color: "var(--text)" }}>{children}</li>,
          strong: ({ children }) => <strong className="font-semibold" style={{ color: "var(--text)" }}>{children}</strong>,
          em: ({ children }) => <em className="italic">{children}</em>,
          hr: () => <hr className="my-2 opacity-30" style={{ borderColor: "var(--border)" }} />,
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 pl-3 my-1 italic" style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}>{children}</blockquote>
          ),
          code: ({ children, className }) => {
            const isBlock = className?.startsWith("language-");
            return isBlock
              ? <code className="block text-xs p-3 rounded-xl overflow-x-auto font-mono" style={{ background: "var(--surface-hover)", color: "var(--text)" }}>{children}</code>
              : <code className="text-xs px-1.5 py-0.5 rounded font-mono" style={{ background: "var(--surface-hover)", color: "var(--text)" }}>{children}</code>;
          },
          pre: ({ children }) => <pre className="my-1">{children}</pre>,
          a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer" className="underline" style={{ color: "var(--text-muted)" }}>{children}</a>,
          table: ({ children }) => <div className="overflow-x-auto my-1"><table className="text-xs w-full border-collapse">{children}</table></div>,
          th: ({ children }) => <th className="text-left px-3 py-1.5 font-semibold border-b text-xs uppercase tracking-wide" style={{ borderColor: "var(--border)", color: "var(--text-faint)" }}>{children}</th>,
          td: ({ children }) => <td className="px-3 py-1.5 border-b text-sm" style={{ borderColor: "var(--border)", color: "var(--text)" }}>{children}</td>,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

function MessageBubble({ message }: { message: Message }) {
  const isUser = message.role === "user";
  return (
    <div className={clsx("flex gap-3", isUser && "flex-row-reverse")}>
      <div className={clsx(
        "w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 border",
        isUser
          ? "border-gray-200 dark:border-zinc-700"
          : "bg-brand/10 border-brand/20"
      )}
        style={isUser ? { background: "var(--surface-hover)" } : undefined}>
        {isUser
          ? <User size={15} style={{ color: "var(--text-muted)" }} />
          : <Bot size={15} className="text-brand" />}
      </div>
      <div
        className={clsx(
          "flex-1 rounded-2xl px-4 py-3 border max-w-4xl",
          isUser ? "rounded-tr-sm" : "rounded-tl-sm"
        )}
        style={{
          background: isUser ? "var(--surface-active)" : "var(--surface)",
          borderColor: isUser ? "rgba(99,102,241,0.2)" : "var(--border)",
        }}
      >
        {isUser
          ? <p className="msg-content">{message.content}</p>
          : <MarkdownContent content={message.content} />
        }
        {message.pii_detected && (
          <div className="flex items-center gap-1 mt-2 text-xs text-amber-600 dark:text-amber-400">
            <Shield size={10} /> PII detected in this message
          </div>
        )}
      </div>
    </div>
  );
}
