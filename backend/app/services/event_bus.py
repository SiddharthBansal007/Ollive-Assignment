"""
Event Bus — Redis Streams based pub/sub.

Architecture:
  Publishers (chatbot API) → XADD → Redis stream "ollive:events"
  Consumer (background worker) → XREAD → processes → writes to DB

Falls back to a no-op if Redis is unavailable so the app stays functional.
"""
from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime
from typing import TYPE_CHECKING, Optional
from uuid import UUID

import redis.asyncio as aioredis

if TYPE_CHECKING:
    from ..llm.wrapper import InferenceLogData

log = logging.getLogger(__name__)

STREAM_KEY = "ollive:events"
CONSUMER_GROUP = "ingestion-workers"


def _json_default(obj):
    if isinstance(obj, (datetime,)):
        return obj.isoformat()
    if isinstance(obj, UUID):
        return str(obj)
    raise TypeError(f"Not serialisable: {type(obj)}")


class EventBus:
    def __init__(self, redis_url: str):
        self._url = redis_url
        self._redis: Optional[aioredis.Redis] = None
        self._available = False

    async def connect(self):
        try:
            self._redis = aioredis.from_url(self._url, decode_responses=True)
            await self._redis.ping()
            self._available = True
            log.info("Event bus connected to Redis")
        except Exception as exc:
            log.warning("Redis unavailable — event bus in no-op mode: %s", exc)
            self._available = False

    async def disconnect(self):
        if self._redis:
            await self._redis.aclose()

    async def publish(self, event_type: str, data: "InferenceLogData"):
        if not self._available or self._redis is None:
            return
        try:
            payload = {
                "event_type": event_type,
                "conversation_id": str(data.conversation_id),
                "provider": data.provider,
                "model": data.model,
                "status": data.status,
                "latency_ms": str(data.latency_ms),
                "prompt_tokens": str(data.usage.prompt_tokens),
                "completion_tokens": str(data.usage.completion_tokens),
                "total_tokens": str(data.usage.total_tokens),
                "input_preview": data.input_preview,
                "output_preview": data.output_preview,
                "error_message": data.error_message or "",
                "request_at": data.request_at.isoformat(),
                "response_at": data.response_at.isoformat(),
            }
            await self._redis.xadd(STREAM_KEY, payload, maxlen=10000)
        except Exception as exc:
            log.error("Failed to publish event: %s", exc)

    async def start_consumer(self, handler):
        """Background task — reads from stream and calls handler(fields: dict)."""
        if not self._available or self._redis is None:
            log.info("Event consumer not started (Redis unavailable)")
            return

        # Ensure consumer group exists
        try:
            await self._redis.xgroup_create(STREAM_KEY, CONSUMER_GROUP, id="0", mkstream=True)
        except aioredis.ResponseError:
            pass  # group already exists

        log.info("Event consumer started, listening on %s", STREAM_KEY)
        last_id = ">"

        while True:
            try:
                results = await self._redis.xreadgroup(
                    CONSUMER_GROUP,
                    "worker-1",
                    {STREAM_KEY: last_id},
                    count=20,
                    block=2000,
                )
                for _stream, messages in (results or []):
                    for msg_id, fields in messages:
                        try:
                            await handler(fields)
                            await self._redis.xack(STREAM_KEY, CONSUMER_GROUP, msg_id)
                        except Exception as exc:
                            log.error("Consumer handler error: %s", exc)
            except asyncio.CancelledError:
                break
            except Exception as exc:
                log.error("Consumer loop error: %s", exc)
                await asyncio.sleep(2)
