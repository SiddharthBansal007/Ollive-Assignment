"""
LLM Logging SDK — wraps any provider and captures inference metadata.

Usage:
    wrapper = LLMWrapper(provider=AnthropicProvider(api_key), event_bus=bus)
    async for chunk in wrapper.stream_chat(messages, model="...", conversation_id=...):
        yield chunk  # StreamChunk with content / done flag
    log = wrapper.last_log  # InferenceLogData with full metadata
"""
from __future__ import annotations

import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import AsyncIterator, Optional
from uuid import UUID

from .base import LLMProvider, ChatMessage, StreamChunk, UsageStats
from ..services.pii_redactor import PIIRedactor


@dataclass
class InferenceLogData:
    conversation_id: UUID
    provider: str
    model: str
    status: str  # success | error | cancelled
    request_at: datetime
    response_at: datetime
    latency_ms: float
    usage: UsageStats
    input_preview: str
    output_preview: str
    error_message: Optional[str] = None


class LLMWrapper:
    """Decorates a provider with automatic logging, PII redaction, and event publishing."""

    def __init__(self, provider: LLMProvider, event_bus=None):
        self._provider = provider
        self._event_bus = event_bus
        self._redactor = PIIRedactor()
        self.last_log: Optional[InferenceLogData] = None

    async def stream_chat(
        self,
        messages: list[ChatMessage],
        model: str,
        conversation_id: UUID,
        max_tokens: int = 2048,
    ) -> AsyncIterator[StreamChunk]:
        # Redact PII from outgoing messages before logging the preview
        safe_input = self._redactor.redact(messages[-1].content) if messages else ""
        input_preview = safe_input[:300]

        request_at = datetime.now(timezone.utc)
        t0 = time.perf_counter()
        full_output = ""
        error: Optional[str] = None

        try:
            async for chunk in self._provider.stream_chat(messages, model, max_tokens):
                if not chunk.done:
                    full_output += chunk.content
                yield chunk
        except Exception as exc:
            error = str(exc)
            yield StreamChunk(content="", done=True)
            raise
        finally:
            response_at = datetime.now(timezone.utc)
            latency_ms = (time.perf_counter() - t0) * 1000
            usage = await self._provider.get_usage() if not error else UsageStats()

            output_preview = self._redactor.redact(full_output)[:300]

            log = InferenceLogData(
                conversation_id=conversation_id,
                provider=self._provider.provider_name,
                model=model,
                status="error" if error else "success",
                request_at=request_at,
                response_at=response_at,
                latency_ms=latency_ms,
                usage=usage,
                input_preview=input_preview,
                output_preview=output_preview,
                error_message=error,
            )
            self.last_log = log

            if self._event_bus:
                await self._event_bus.publish("inference_completed", log)
