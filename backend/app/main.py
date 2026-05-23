"""
Ollive — LLM Inference Logger
FastAPI application entrypoint.
"""
import asyncio
import logging
from contextlib import asynccontextmanager
from typing import Optional

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import settings, DEFAULT_MODELS
from .database import create_tables
from .services.event_bus import EventBus
from .llm.wrapper import LLMWrapper

log = logging.getLogger("ollive")
logging.basicConfig(level=logging.DEBUG if settings.debug else logging.INFO)

# ── Singletons ────────────────────────────────────────────────────────────────

event_bus = EventBus(settings.redis_url)
_wrappers: dict[str, LLMWrapper] = {}


_PLACEHOLDER = {"sk-...", "AIza...", "sk-ant-..."}


def _real_key(value: Optional[str]) -> Optional[str]:
    """Return the key only if it looks like a real credential, not a placeholder."""
    if not value or value.strip() in _PLACEHOLDER or value.strip().endswith("..."):
        return None
    return value.strip()


def _build_wrappers():
    """Instantiate LLM wrappers for each configured provider."""
    from .llm.anthropic_provider import AnthropicProvider
    from .llm.openai_provider import OpenAIProvider
    from .llm.gemini_provider import GeminiProvider

    if key := _real_key(settings.anthropic_api_key):
        _wrappers["anthropic"] = LLMWrapper(AnthropicProvider(key), event_bus)
        log.info("Anthropic provider ready")
    else:
        log.info("Anthropic: no key configured, skipping")

    if key := _real_key(settings.openai_api_key):
        _wrappers["openai"] = LLMWrapper(OpenAIProvider(key), event_bus)
        log.info("OpenAI provider ready")
    else:
        log.info("OpenAI: no key configured, skipping")

    if key := _real_key(settings.gemini_api_key):
        _wrappers["gemini"] = LLMWrapper(GeminiProvider(key), event_bus)
        log.info("Gemini provider ready")
    else:
        log.info("Gemini: no key configured, skipping")

    if not _wrappers:
        log.warning("No LLM API keys configured — chat will return errors")


def get_wrapper(provider: str) -> Optional[LLMWrapper]:
    return _wrappers.get(provider)


# ── Event consumer handler ────────────────────────────────────────────────────

async def _handle_event(fields: dict):
    """Persist events received from Redis stream into the events table."""
    from .database import async_session_factory
    from .models import Event
    import uuid

    async with async_session_factory() as db:
        event = Event(
            event_type=fields.get("event_type", "unknown"),
            conversation_id=uuid.UUID(fields["conversation_id"]) if fields.get("conversation_id") else None,
            payload=dict(fields),
            processed=True,
        )
        db.add(event)
        await db.commit()


# ── Lifespan ──────────────────────────────────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    await create_tables()
    await event_bus.connect()
    _build_wrappers()

    consumer_task = asyncio.create_task(event_bus.start_consumer(_handle_event))

    yield

    consumer_task.cancel()
    await event_bus.disconnect()


# ── App ───────────────────────────────────────────────────────────────────────

app = FastAPI(
    title="Ollive Inference Logger",
    version="1.0.0",
    description="Multi-provider LLM chatbot with real-time inference logging",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

from .routers import chat, conversations, dashboard, ingestion  # noqa: E402

app.include_router(conversations.router, prefix="/api")
app.include_router(chat.router, prefix="/api")
app.include_router(dashboard.router, prefix="/api")
app.include_router(ingestion.router, prefix="/api")


@app.get("/health")
async def health():
    providers = list(_wrappers.keys())
    return {
        "status": "ok",
        "providers": providers,
        "redis": event_bus._available,
    }


@app.get("/api/providers")
async def list_providers():
    from .config import PROVIDER_MODELS

    key_map = {
        "anthropic": settings.anthropic_api_key,
        "openai": settings.openai_api_key,
        "gemini": settings.gemini_api_key,
    }
    return [
        {
            "provider": p,
            "models": PROVIDER_MODELS[p],
            "default_model": DEFAULT_MODELS[p],
            "available": bool(key_map.get(p)),
        }
        for p in PROVIDER_MODELS
    ]
