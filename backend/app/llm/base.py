from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import AsyncIterator, Optional


@dataclass
class ChatMessage:
    role: str  # user | assistant | system
    content: str


@dataclass
class StreamChunk:
    content: str
    done: bool = False


@dataclass
class UsageStats:
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0


class LLMProvider(ABC):
    """Base class all provider implementations must satisfy."""

    @abstractmethod
    async def stream_chat(
        self,
        messages: list[ChatMessage],
        model: str,
        max_tokens: int = 2048,
    ) -> AsyncIterator[StreamChunk]:
        """Yield StreamChunk objects; last chunk has done=True and carries usage via the wrapper."""
        ...

    @abstractmethod
    async def get_usage(self) -> UsageStats:
        """Return token usage from the last completed call."""
        ...

    @property
    @abstractmethod
    def provider_name(self) -> str: ...
