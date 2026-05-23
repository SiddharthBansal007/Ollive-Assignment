from datetime import datetime
from typing import Optional, Any
from uuid import UUID
from pydantic import BaseModel, Field


# ── Conversation ──────────────────────────────────────────────────────────────

class ConversationCreate(BaseModel):
    provider: str
    model: str
    title: Optional[str] = None


class ConversationOut(BaseModel):
    id: UUID
    title: str
    status: str
    provider: str
    model: str
    message_count: int
    total_tokens: int
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


# ── Message ───────────────────────────────────────────────────────────────────

class MessageOut(BaseModel):
    id: UUID
    conversation_id: UUID
    role: str
    content: str
    pii_detected: bool
    pii_types: Optional[list[str]] = None
    created_at: datetime

    model_config = {"from_attributes": True}


# ── Chat request ──────────────────────────────────────────────────────────────

class ChatRequest(BaseModel):
    content: str = Field(..., min_length=1, max_length=32000)


# ── Inference Log ─────────────────────────────────────────────────────────────

class InferenceLogOut(BaseModel):
    id: UUID
    conversation_id: UUID
    message_id: Optional[UUID] = None
    provider: str
    model: str
    prompt_tokens: Optional[int] = None
    completion_tokens: Optional[int] = None
    total_tokens: Optional[int] = None
    latency_ms: Optional[float] = None
    status: str
    error_message: Optional[str] = None
    request_at: Optional[datetime] = None
    response_at: Optional[datetime] = None
    input_preview: Optional[str] = None
    output_preview: Optional[str] = None
    created_at: datetime

    model_config = {"from_attributes": True}


# ── Ingestion (external SDK payload) ─────────────────────────────────────────

class IngestLogPayload(BaseModel):
    conversation_id: UUID
    provider: str
    model: str
    prompt_tokens: Optional[int] = None
    completion_tokens: Optional[int] = None
    total_tokens: Optional[int] = None
    latency_ms: Optional[float] = None
    status: str
    error_message: Optional[str] = None
    request_at: Optional[datetime] = None
    response_at: Optional[datetime] = None
    input_preview: Optional[str] = None
    output_preview: Optional[str] = None
    metadata: Optional[dict[str, Any]] = None


# ── Dashboard ─────────────────────────────────────────────────────────────────

class DashboardStats(BaseModel):
    total_requests: int
    successful_requests: int
    error_requests: int
    error_rate: float
    avg_latency_ms: float
    p95_latency_ms: float
    total_tokens: int
    active_conversations: int


class LatencyPoint(BaseModel):
    ts: str
    avg_ms: float
    p95_ms: float
    p99_ms: float
    count: int


class ProviderBreakdown(BaseModel):
    provider: str
    requests: int
    tokens: int
    avg_latency_ms: float
    error_rate: float


class ModelBreakdown(BaseModel):
    model: str
    provider: str
    requests: int
    tokens: int
    avg_latency_ms: float
    error_rate: float


class ThroughputPoint(BaseModel):
    ts: str
    requests: int
    tokens: int
    errors: int


# ── Providers list ────────────────────────────────────────────────────────────

class ProviderInfo(BaseModel):
    provider: str
    models: list[str]
    default_model: Optional[str] = None
    available: bool
