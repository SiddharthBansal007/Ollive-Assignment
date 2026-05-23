"""
Chat router — handles streaming LLM responses via Server-Sent Events.

Flow per request:
  1. Validate conversation exists and is active
  2. Persist user message (with PII detection)
  3. Build message history and call LLM via wrapper
  4. Stream tokens as SSE to client
  5. On completion, persist assistant message + inference log
  6. Publish event to Redis stream
"""
import json
import time
from typing import AsyncIterator
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..database import get_db
from ..models import Conversation, Message, InferenceLog
from ..schemas import ChatRequest
from ..llm.base import ChatMessage
from ..services.pii_redactor import PIIRedactor
from ..config import settings

router = APIRouter(prefix="/chat", tags=["chat"])

_redactor = PIIRedactor()


def _make_title(text: str, max_len: int = 55) -> str:
    clean = " ".join(text.split())
    if len(clean) <= max_len:
        return clean
    truncated = clean[:max_len]
    last_space = truncated.rfind(" ")
    return (truncated[:last_space] if last_space > 20 else truncated) + "…"


async def _gen_title(wrapper, user_content: str, assistant_preview: str, model: str, conversation_id) -> str:
    """Ask the LLM for a short descriptive title — falls back to truncation on any error."""
    try:
        prompt = [ChatMessage(
            role="user",
            content=(
                "Generate a concise 3-6 word title for a conversation where:\n"
                f"User asked: {user_content[:300]}\n"
                f"Assistant replied: {assistant_preview[:300]}\n"
                "Return ONLY the title — no quotes, no period, no explanation."
            ),
        )]
        title = ""
        async for chunk in wrapper.stream_chat(messages=prompt, model=model, conversation_id=conversation_id):
            if not chunk.done:
                title += chunk.content
        title = title.strip().strip('"\'').strip()[:60]
        return title or _make_title(user_content)
    except Exception:
        return _make_title(user_content)


def _build_sse(data: dict) -> str:
    return f"data: {json.dumps(data)}\n\n"


async def _stream_llm(
    conversation: Conversation,
    user_content: str,
    history: list[Message],
    request: Request,
    db: AsyncSession,
):
    """Inner async generator that yields SSE bytes."""
    from ..main import get_wrapper  # lazy import to avoid circular

    wrapper = get_wrapper(conversation.provider)
    if not wrapper:
        yield _build_sse({
            "type": "error",
            "message": (
                f"Provider '{conversation.provider}' is not active. "
                f"Add {conversation.provider.upper()}_API_KEY to your .env file, "
                f"then run: docker compose restart backend"
            ),
        })
        return

    messages = [
        ChatMessage(role="system", content="You are a helpful, knowledgeable assistant. Provide thorough, well-structured responses with relevant detail. Use markdown formatting, bullet points, and code blocks where appropriate."),
        *[ChatMessage(role=m.role, content=m.content) for m in history],
        ChatMessage(role="user", content=user_content),
    ]

    full_output = ""
    cancelled = False

    try:
        async for chunk in wrapper.stream_chat(
            messages=messages,
            model=conversation.model,
            conversation_id=conversation.id,
        ):
            if await request.is_disconnected():
                cancelled = True
                break
            if not chunk.done:
                full_output += chunk.content
                yield _build_sse({"type": "token", "content": chunk.content})
    except Exception as exc:
        yield _build_sse({"type": "error", "message": str(exc)})
        return

    # Persist assistant message
    log_data = wrapper.last_log
    assistant_msg = Message(
        conversation_id=conversation.id,
        role="assistant",
        content=full_output,
    )
    db.add(assistant_msg)
    await db.flush()

    # Persist inference log
    if log_data:
        ilog = InferenceLog(
            conversation_id=conversation.id,
            message_id=assistant_msg.id,
            provider=log_data.provider,
            model=log_data.model,
            prompt_tokens=log_data.usage.prompt_tokens,
            completion_tokens=log_data.usage.completion_tokens,
            total_tokens=log_data.usage.total_tokens,
            latency_ms=log_data.latency_ms,
            status="cancelled" if cancelled else log_data.status,
            error_message=log_data.error_message,
            request_at=log_data.request_at,
            response_at=log_data.response_at,
            input_preview=log_data.input_preview,
            output_preview=log_data.output_preview,
        )
        db.add(ilog)

    # Update conversation stats
    conversation.message_count += 2  # user + assistant
    conversation.total_tokens += (log_data.usage.total_tokens if log_data else 0)
    if cancelled:
        conversation.status = "cancelled"

    # Auto-title: use LLM to generate a descriptive title on the first exchange
    if conversation.title == "New Conversation" and len(history) == 0:
        conversation.title = await _gen_title(wrapper, user_content, full_output[:300], conversation.model, conversation.id)

    await db.commit()

    usage = log_data.usage if log_data else None
    yield _build_sse({
        "type": "done",
        "message_id": str(assistant_msg.id),
        "latency_ms": round(log_data.latency_ms, 1) if log_data else 0,
        "tokens": {
            "prompt": usage.prompt_tokens if usage else 0,
            "completion": usage.completion_tokens if usage else 0,
            "total": usage.total_tokens if usage else 0,
        },
        "cancelled": cancelled,
    })


@router.post("/{conversation_id}/messages")
async def stream_message(
    conversation_id: UUID,
    body: ChatRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    conv = await db.get(Conversation, conversation_id)
    if not conv:
        raise HTTPException(404, "Conversation not found")
    if conv.status != "active":
        raise HTTPException(400, f"Conversation is '{conv.status}' — start a new one or resume")

    # Detect PII in user message
    pii_types = _redactor.detect(body.content)
    user_msg = Message(
        conversation_id=conversation_id,
        role="user",
        content=body.content,
        pii_detected=bool(pii_types),
        pii_types=pii_types or None,
    )
    db.add(user_msg)
    await db.flush()

    # Load history (all messages before this one)
    result = await db.execute(
        select(Message)
        .where(Message.conversation_id == conversation_id, Message.id != user_msg.id)
        .order_by(Message.created_at)
        .limit(20)  # keep last 20 turns in context
    )
    history = result.scalars().all()

    return StreamingResponse(
        _stream_llm(conv, body.content, history, request, db),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
