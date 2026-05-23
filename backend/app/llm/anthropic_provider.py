from typing import AsyncIterator
import anthropic
from .base import LLMProvider, ChatMessage, StreamChunk, UsageStats


class AnthropicProvider(LLMProvider):
    def __init__(self, api_key: str):
        self._client = anthropic.AsyncAnthropic(api_key=api_key)
        self._last_usage = UsageStats()

    @property
    def provider_name(self) -> str:
        return "anthropic"

    async def stream_chat(
        self,
        messages: list[ChatMessage],
        model: str,
        max_tokens: int = 2048,
    ) -> AsyncIterator[StreamChunk]:
        system_msgs = [m for m in messages if m.role == "system"]
        chat_msgs = [{"role": m.role, "content": m.content} for m in messages if m.role != "system"]
        system_text = system_msgs[0].content if system_msgs else None

        kwargs = {
            "model": model,
            "max_tokens": max_tokens,
            "messages": chat_msgs,
        }
        if system_text:
            kwargs["system"] = system_text

        async with self._client.messages.stream(**kwargs) as stream:
            async for text in stream.text_stream:
                yield StreamChunk(content=text)

            final = await stream.get_final_message()
            usage = final.usage
            self._last_usage = UsageStats(
                prompt_tokens=usage.input_tokens,
                completion_tokens=usage.output_tokens,
                total_tokens=usage.input_tokens + usage.output_tokens,
            )

        yield StreamChunk(content="", done=True)

    async def get_usage(self) -> UsageStats:
        return self._last_usage
