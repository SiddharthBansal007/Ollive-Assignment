# Ollive — LLM Inference Logger

A production-grade inference logging and ingestion system built on top of a multi-provider AI chatbot. One `docker compose up` starts everything.

---

## Features

| Category | Details |
|---|---|
| **Multi-provider chatbot** | Anthropic Claude, OpenAI GPT, Google Gemini — all streaming via SSE |
| **LLM Wrapper SDK** | Auto-captures latency, token usage, status, timestamps on every call |
| **Event-based ingestion** | Redis Streams → consumer worker → PostgreSQL (no polling) |
| **PII redaction** | Email, phone, SSN, credit card, IP, API keys stripped from log previews |
| **Analytics dashboard** | Latency p95/p99, throughput, error rate, provider & model breakdown, live auto-refresh |
| **Conversation management** | List, resume, delete conversations; LLM-generated titles |
| **Markdown rendering** | AI responses render with headings, tables, code blocks, lists |
| **Dark / light mode** | Persisted theme toggle |
| **One-command setup** | `docker compose up --build` |

---

## Quick Start

### 1. Copy and configure environment

```bash
cp .env.example .env
# Add at least one LLM API key:
#   ANTHROPIC_API_KEY=sk-ant-...   https://console.anthropic.com
#   OPENAI_API_KEY=sk-...          https://platform.openai.com/api-keys
#   GEMINI_API_KEY=AIza...         https://aistudio.google.com/app/apikey
```

### 2. Start everything

```bash
docker compose up --build
```

| Service | URL |
|---|---|
| Chat UI | http://localhost:3000 |
| Dashboard | http://localhost:3000/dashboard |
| REST API | http://localhost:8000 |
| Interactive API docs | http://localhost:8000/docs |

> **No API key?** The backend starts and logs a warning; configure one key and run `docker compose restart backend`.

### Local development (without Docker)

```bash
# Backend
cd backend
python -m venv .venv && source .venv/bin/activate  # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload

# Frontend (separate terminal)
cd frontend
npm install && npm run dev
```

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        Browser (Next.js 14)                     │
│   Chat UI · History · Dashboard · Dark/Light · Provider picker  │
└────────────────────┬────────────────────────────────────────────┘
                     │  REST + SSE streaming
                     │
┌────────────────────▼────────────────────────────────────────────┐
│                      FastAPI Backend (Python 3.12)              │
│                                                                 │
│  ┌─────────────┐  ┌──────────────┐  ┌──────────────────────┐    │
│  │ /chat router│  │/conversations│  │  /dashboard router   │    │
│  │  (SSE stream│  │   (CRUD)     │  │  (metrics + logs)    │    │
│  └──────┬──────┘  └──────────────┘  └──────────────────────┘    │
│         │                                                       │
│  ┌──────▼──────────────────────────────────────────────────┐    │
│  │                    LLM Wrapper SDK                      │    │
│  │  • Measures wall-clock latency                          │    │
│  │  • Collects token usage (prompt / completion / total)   │    │
│  │  • Runs PII redaction on input & output previews        │    │
│  │  • Publishes inference_completed event → Redis          │    │
│  └──────┬──────────────┬─────────────┬─────────────────────┘    │
│         │              │             │                          │
│  ┌──────▼──┐    ┌──────▼──┐   ┌──────▼──┐                       │
│  │Anthropic│    │ OpenAI  │   │ Gemini  │ (provider adapters)   │
│  └─────────┘    └─────────┘   └─────────┘                       │
│                                                                 │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │                  Redis Streams (event bus)                │  │
│  │   XADD ollive:events  →  XREADGROUP ingestion-workers     │  │
│  └───────────────────────────┬───────────────────────────────┘  │
│                              │                                  │
│  ┌───────────────────────────▼───────────────────────────────┐  │
│  │              Ingestion Worker (asyncio background task)   │  │
│  │   Reads events · Persists InferenceLog · ACKs message     │  │
│  └────────────────────────────┬──────────────────────────────┘  │
└───────────────────────────────┼─────────────────────────────────┘
                                │
                    ┌───────────▼────────────┐
                    │       PostgreSQL       │
                    │  conversations         │
                    │  messages              │
                    │  inference_logs        │
                    │  events                │
                    └────────────────────────┘
```

---

## Database Schema

### `conversations`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | Auto-generated |
| `title` | VARCHAR(255) | LLM-generated on first exchange |
| `status` | VARCHAR(20) | `active` · `cancelled` · `completed` |
| `provider` | VARCHAR(50) | `anthropic` · `openai` · `gemini` |
| `model` | VARCHAR(100) | e.g. `gemini-2.5-pro` |
| `message_count` | INT | Maintained as messages are added |
| `total_tokens` | INT | Cumulative token spend |
| `created_at` / `updated_at` | TIMESTAMPTZ | UTC |

### `messages`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `conversation_id` | UUID FK | Cascade delete |
| `role` | VARCHAR(20) | `user` · `assistant` · `system` |
| `content` | TEXT | Raw user text (not redacted) |
| `pii_detected` | BOOL | Set by `PIIRedactor.detect()` |
| `pii_types` | JSONB | Array of detected PII categories |
| `created_at` | TIMESTAMPTZ | |

### `inference_logs`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `conversation_id` | UUID FK | Denormalized for fast dashboard queries |
| `message_id` | UUID FK (nullable) | Links to assistant message |
| `provider` / `model` | VARCHAR | Denormalized — avoids JOIN on every dashboard query |
| `prompt_tokens` / `completion_tokens` / `total_tokens` | INT | From provider response |
| `latency_ms` | FLOAT | Wall-clock time from request to last token |
| `status` | VARCHAR(20) | `success` · `error` · `cancelled` |
| `error_message` | TEXT | Set when `status = error` |
| `request_at` / `response_at` | TIMESTAMPTZ | Provider-level timestamps |
| `input_preview` / `output_preview` | TEXT | First 300 chars, PII-redacted |
| `created_at` | TIMESTAMPTZ | |

### `events`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `event_type` | VARCHAR(100) | e.g. `inference_completed` |
| `conversation_id` | UUID (nullable) | |
| `payload` | JSONB | Full event data |
| `processed` | BOOL | `true` after worker ACKs |
| `created_at` | TIMESTAMPTZ | |

**Schema design decisions:**
- **UUIDs as PKs** — safe for distributed writes; no integer sequence guessing
- **Denormalised `provider`/`model` in `inference_logs`** — dashboard aggregations run on a single table with no joins
- **PII-safe previews** — `input_preview`/`output_preview` are capped at 300 chars and regex-redacted; full user messages in `messages.content` are stored as-is (user owns their data)
- **Append-only `events` table** — immutable audit trail; Redis consumer marks `processed=true` but never deletes rows
- **Cascade deletes** — deleting a conversation removes all messages, logs, and events

---

## Ingestion Flow

```
1. POST /api/chat/{id}/messages
      │
2.    ├─ Save user message to DB
      │
3.    ├─ LLMWrapper.stream_chat()
      │     • starts timer
      │     • calls provider (Anthropic / OpenAI / Gemini)
      │     • streams tokens back as SSE
      │     • stops timer on last token
      │     • collects token usage
      │     • redacts PII from previews
      │
4.    ├─ Stream tokens to browser as SSE  →  "data: {type:token, content:…}"
      │
5.    ├─ On completion:
      │     • persist assistant Message
      │     • persist InferenceLog (direct DB write — no Redis dependency)
      │     • publish inference_completed → Redis Stream (XADD)
      │     • update conversation stats + LLM-generated title (first message only)
      │
6.    └─ SSE "done" event sent to browser

Redis consumer (background):
      XREADGROUP → handler → persist Event row → XACK
```

**Dual-write strategy:** inference logs are written directly by the chat router AND published to Redis. If Redis is unavailable, no data is lost. The event table provides an audit trail when Redis is healthy.

---

## Logging Strategy

- **Structured events** — every inference emits a typed `inference_completed` event with provider, model, latency, tokens, status
- **PII-safe by default** — `input_preview`/`output_preview` in logs are regex-redacted before storage. Patterns covered: email, phone (US), SSN, credit card, IPv4, API key prefixes (`sk-`, `pk-`, `AIza…`)
- **Near-real-time** — Redis Streams deliver events to the worker within milliseconds; dashboard data is always fresh
- **Graceful degradation** — if Redis is down, the app logs a warning but continues; direct DB writes ensure no loss

---

## Scaling Considerations

| Concern | Current approach | At scale |
|---|---|---|
| **Ingestion throughput** | Single asyncio consumer (`worker-1`) | Multiple consumers in the same group; partition by `conversation_id` |
| **DB write pressure** | Direct write per request | Batch inserts via consumer; separate read replica for dashboard queries |
| **Redis availability** | No-op fallback if down | Redis Sentinel / Cluster; persist stream to disk (`appendonly yes`) |
| **LLM provider failover** | Error propagated to UI | Retry with exponential backoff; fall back to secondary provider |
| **Dashboard performance** | `generate_series` + LEFT JOIN | Materialised views or summary table updated by the consumer |
| **Frontend** | Next.js `npm run dev` | `next build` + CDN; edge-cached API routes |

---

## Failure Handling

| Failure | Behaviour |
|---|---|
| **Redis down** | Event bus no-ops silently; chat and direct DB writes continue normally |
| **Database down** | Requests fail with HTTP 500; no silent data loss |
| **LLM API error** | Caught in wrapper; SSE `{type:error}` sent to browser; `InferenceLog.status = "error"` |
| **Client disconnects mid-stream** | `request.is_disconnected()` detected; conversation marked `cancelled`; partial log stored |
| **Invalid/missing API key** | Provider skipped at startup; actionable error shown in UI |

---

## Environment Variables

| Variable | Required | Default | Notes |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | One of these three | — | https://console.anthropic.com |
| `OPENAI_API_KEY` | One of these three | — | https://platform.openai.com/api-keys |
| `GEMINI_API_KEY` | One of these three | — | https://aistudio.google.com/app/apikey |
| `DEFAULT_PROVIDER` | No | `gemini` | Which provider to select by default in the UI |
| `DATABASE_URL` | No | `postgresql+asyncpg://postgres:postgres@db:5432/ollive` | Postgres connection string |
| `REDIS_URL` | No | `redis://redis:6379` | Redis connection string |
| `DEBUG` | No | `false` | Enables SQLAlchemy query logging |

---

## Project Structure

```
.
├── docker-compose.yml          # Orchestrates db, redis, backend, frontend
├── .env.example                # Template — copy to .env and fill in keys
│
├── backend/
│   ├── Dockerfile
│   ├── requirements.txt
│   └── app/
│       ├── main.py             # FastAPI app, lifespan (startup/shutdown)
│       ├── config.py           # Pydantic-settings (reads .env)
│       ├── models.py           # SQLAlchemy ORM models
│       ├── schemas.py          # Pydantic request/response schemas
│       ├── database.py         # Async engine + session factory
│       ├── llm/
│       │   ├── base.py         # ChatMessage, StreamChunk, base class
│       │   ├── wrapper.py      # LLMWrapper SDK (latency, tokens, PII, events)
│       │   ├── anthropic_provider.py
│       │   ├── openai_provider.py
│       │   └── gemini_provider.py
│       ├── services/
│       │   ├── event_bus.py    # Redis Streams publish + XREADGROUP consumer
│       │   └── pii_redactor.py # Regex-based PII detection & redaction
│       └── routers/
│           ├── chat.py         # SSE streaming chat endpoint
│           ├── conversations.py# CRUD + cancel + rename
│           ├── dashboard.py    # Metrics, latency series, provider/model breakdown
│           └── ingestion.py    # External SDK ingest endpoint
│
└── frontend/
    ├── Dockerfile
    ├── package.json
    └── src/
        ├── app/
        │   ├── chat/[[...id]]/page.tsx   # Chat page (optional catch-all route)
        │   ├── conversations/page.tsx    # History page
        │   └── dashboard/page.tsx        # Metrics dashboard
        ├── components/
        │   ├── ChatInterface.tsx          # Main chat UI, streaming, markdown render
        │   ├── Sidebar.tsx               # Navigation + recent chats + theme toggle
        │   ├── ConversationList.tsx      # History table with filters
        │   ├── MetricsDashboard.tsx      # Recharts dashboard
        │   └── ThemeProvider.tsx         # Dark/light context + localStorage
        └── lib/
            ├── api.ts                    # All fetch calls (REST + SSE)
            └── types.ts                  # TypeScript interfaces
```

---

## What I'd Improve with More Time

1. **Kubernetes** — Helm chart with HPA; separate Deployment for the ingestion worker so it scales independently
2. **Alembic migrations** — replace `create_all` with versioned schema migrations
3. **Auth** — JWT/OAuth so multiple users have isolated conversation history
4. **Retry & dead-letter queue** — exponential backoff on LLM errors; dead-letter Redis stream for failed events
5. **Cost tracking** — per-provider price-per-token config; budget alerts in the dashboard
6. **Trace IDs** — propagate a trace ID through frontend → backend → provider for OpenTelemetry distributed tracing
7. **Evals** — attach quality scores to responses; track regression over time
8. **Alarms** — webhook or email alert when error rate exceeds threshold

---

## Bonus Features Implemented

- [x] Multi-provider support (Anthropic, OpenAI, Gemini)
- [x] Streaming responses (SSE)
- [x] Latency + Throughput + Error rate dashboards with live auto-refresh
- [x] Docker Compose one-command setup
- [x] Event-based architecture (Redis Streams + consumer group)
- [x] PII redaction on log previews
- [x] Frontend: cancel, list, resume conversations
- [x] LLM-generated conversation titles
- [x] Model-level analytics breakdown
- [ ] Self-hosted k8s (architecture documented above)
