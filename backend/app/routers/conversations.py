from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..database import get_db
from ..models import Conversation, Message
from ..schemas import ConversationCreate, ConversationOut, MessageOut
from ..config import PROVIDER_MODELS

router = APIRouter(prefix="/conversations", tags=["conversations"])


@router.post("", response_model=ConversationOut, status_code=status.HTTP_201_CREATED)
async def create_conversation(body: ConversationCreate, db: AsyncSession = Depends(get_db)):
    if body.provider not in PROVIDER_MODELS:
        raise HTTPException(400, f"Unknown provider '{body.provider}'")
    if body.model not in PROVIDER_MODELS[body.provider]:
        raise HTTPException(400, f"Unknown model '{body.model}' for provider '{body.provider}'")

    conv = Conversation(
        provider=body.provider,
        model=body.model,
        title=body.title or "New Conversation",
    )
    db.add(conv)
    await db.flush()
    await db.refresh(conv)
    return conv


@router.get("", response_model=list[ConversationOut])
async def list_conversations(
    skip: int = 0,
    limit: int = 50,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Conversation).order_by(Conversation.updated_at.desc()).offset(skip).limit(limit)
    )
    return result.scalars().all()


@router.get("/{conversation_id}", response_model=ConversationOut)
async def get_conversation(conversation_id: UUID, db: AsyncSession = Depends(get_db)):
    conv = await db.get(Conversation, conversation_id)
    if not conv:
        raise HTTPException(404, "Conversation not found")
    return conv


@router.get("/{conversation_id}/messages", response_model=list[MessageOut])
async def get_messages(conversation_id: UUID, db: AsyncSession = Depends(get_db)):
    conv = await db.get(Conversation, conversation_id)
    if not conv:
        raise HTTPException(404, "Conversation not found")

    result = await db.execute(
        select(Message)
        .where(Message.conversation_id == conversation_id)
        .order_by(Message.created_at)
    )
    return result.scalars().all()


@router.patch("/{conversation_id}/title", response_model=ConversationOut)
async def rename_conversation(
    conversation_id: UUID,
    body: dict,
    db: AsyncSession = Depends(get_db),
):
    conv = await db.get(Conversation, conversation_id)
    if not conv:
        raise HTTPException(404, "Conversation not found")
    title = (body.get("title") or "").strip()
    if not title:
        raise HTTPException(400, "title must not be empty")
    conv.title = title[:255]
    await db.flush()
    await db.refresh(conv)
    return conv


@router.patch("/{conversation_id}/cancel", response_model=ConversationOut)
async def cancel_conversation(conversation_id: UUID, db: AsyncSession = Depends(get_db)):
    conv = await db.get(Conversation, conversation_id)
    if not conv:
        raise HTTPException(404, "Conversation not found")
    if conv.status != "active":
        raise HTTPException(400, f"Conversation is already '{conv.status}'")

    conv.status = "cancelled"
    await db.flush()
    await db.refresh(conv)
    return conv


@router.delete("/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_conversation(conversation_id: UUID, db: AsyncSession = Depends(get_db)):
    conv = await db.get(Conversation, conversation_id)
    if not conv:
        raise HTTPException(404, "Conversation not found")
    await db.delete(conv)
