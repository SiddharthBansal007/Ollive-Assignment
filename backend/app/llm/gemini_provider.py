from typing import AsyncIterator
import google.generativeai as genai
from .base import LLMProvider, ChatMessage, StreamChunk, UsageStats


class GeminiProvider(LLMProvider):
    def __init__(self, api_key: str):
        genai.configure(api_key=api_key)
        self._last_usage = UsageStats()

    @property
    def provider_name(self) -> str:
        return "gemini"

    async def stream_chat(
        self,
        messages: list[ChatMessage],
        model: str,
        max_tokens: int = 2048,
    ) -> AsyncIterator[StreamChunk]:
        gmodel = genai.GenerativeModel(
            model_name=model,
            generation_config=genai.GenerationConfig(max_output_tokens=max_tokens),
        )

        # Map system prompt and build Gemini history
        history = []
        system_text = None
        for msg in messages[:-1]:  # all but last
            if msg.role == "system":
                system_text = msg.content
                continue
            role = "user" if msg.role == "user" else "model"
            history.append({"role": role, "parts": [msg.content]})

        chat = gmodel.start_chat(history=history)
        last_msg = messages[-1].content
        if system_text:
            last_msg = f"{system_text}\n\n{last_msg}"

        # Gemini streaming is sync; run in executor
        import asyncio
        loop = asyncio.get_event_loop()
        response = await loop.run_in_executor(
            None,
            lambda: chat.send_message(last_msg, stream=True),
        )

        prompt_tokens = 0
        completion_tokens = 0

        for chunk in response:
            text = chunk.text if hasattr(chunk, "text") else ""
            if text:
                yield StreamChunk(content=text)
            meta = getattr(chunk, "usage_metadata", None)
            if meta:
                prompt_tokens = getattr(meta, "prompt_token_count", 0) or 0
                completion_tokens = getattr(meta, "candidates_token_count", 0) or 0

        self._last_usage = UsageStats(
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=prompt_tokens + completion_tokens,
        )
        yield StreamChunk(content="", done=True)

    async def get_usage(self) -> UsageStats:
        return self._last_usage
