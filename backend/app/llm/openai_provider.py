from typing import AsyncIterator
from openai import AsyncOpenAI
from .base import LLMProvider, ChatMessage, StreamChunk, UsageStats


class OpenAIProvider(LLMProvider):
    def __init__(self, api_key: str):
        self._client = AsyncOpenAI(api_key=api_key)
        self._last_usage = UsageStats()

    @property
    def provider_name(self) -> str:
        return "openai"

    async def stream_chat(
        self,
        messages: list[ChatMessage],
        model: str,
        max_tokens: int = 2048,
    ) -> AsyncIterator[StreamChunk]:
        oai_messages = [{"role": m.role, "content": m.content} for m in messages]

        stream = await self._client.chat.completions.create(
            model=model,
            messages=oai_messages,
            max_tokens=max_tokens,
            stream=True,
            stream_options={"include_usage": True},
        )

        async for chunk in stream:
            if chunk.choices and chunk.choices[0].delta.content:
                yield StreamChunk(content=chunk.choices[0].delta.content)
            if chunk.usage:
                self._last_usage = UsageStats(
                    prompt_tokens=chunk.usage.prompt_tokens,
                    completion_tokens=chunk.usage.completion_tokens,
                    total_tokens=chunk.usage.total_tokens,
                )

        yield StreamChunk(content="", done=True)

    async def get_usage(self) -> UsageStats:
        return self._last_usage
