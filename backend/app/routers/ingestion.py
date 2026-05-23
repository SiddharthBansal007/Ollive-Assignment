"""
Ingestion router — external endpoint for the logging SDK to push inference logs.

This is the "ingestion pipeline" endpoint: any LLM wrapper (external or internal)
can POST here to store logs without going through the chat router.
"""
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from ..database import get_db
from ..models import InferenceLog, Event, Conversation
from ..schemas import IngestLogPayload, InferenceLogOut

router = APIRouter(prefix="/ingest", tags=["ingestion"])


@router.post("/log", response_model=InferenceLogOut, status_code=status.HTTP_201_CREATED)
async def ingest_log(payload: IngestLogPayload, db: AsyncSession = Depends(get_db)):
    """
    Receive an inference log from an external SDK.
    Validates the conversation exists, then stores the log.
    """
    conv = await db.get(Conversation, payload.conversation_id)
    if not conv:
        raise HTTPException(404, f"Conversation {payload.conversation_id} not found")

    ilog = InferenceLog(
        conversation_id=payload.conversation_id,
        provider=payload.provider,
        model=payload.model,
        prompt_tokens=payload.prompt_tokens,
        completion_tokens=payload.completion_tokens,
        total_tokens=payload.total_tokens,
        latency_ms=payload.latency_ms,
        status=payload.status,
        error_message=payload.error_message,
        request_at=payload.request_at,
        response_at=payload.response_at,
        input_preview=payload.input_preview,
        output_preview=payload.output_preview,
    )
    db.add(ilog)

    # Append to event store
    event = Event(
        event_type="external_ingest",
        conversation_id=payload.conversation_id,
        payload={
            "provider": payload.provider,
            "model": payload.model,
            "status": payload.status,
            "total_tokens": payload.total_tokens,
            "latency_ms": payload.latency_ms,
            "extra_metadata": payload.metadata,
        },
        processed=True,
    )
    db.add(event)

    await db.flush()
    await db.refresh(ilog)
    return ilog


@router.get("/health")
async def health():
    return {"status": "ok"}
