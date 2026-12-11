import os
from typing import Any, Dict, List, Tuple

from .base_adapter import AdapterError, LLMAdapter, post_with_retry


class AnthropicAdapter(LLMAdapter):
    provider = "anthropic"

    def __init__(self, model: str = None, **options: Any):
        super().__init__(model or "claude-sonnet-5-5", **options)
        self.api_key = options.get("api_key") or os.getenv("ANTHROPIC_API_KEY", "")
        base = options.get("base_url") or os.getenv("COURT_ANTHROPIC_BASE_URL") or "https://api.anthropic.com"
        self.endpoint = base.rstrip("/") + "/v1/messages"

    def available(self) -> Tuple[bool, str]:
        return (bool(self.api_key), "" if self.api_key else "ANTHROPIC_API_KEY is not set")

    def chat(self, system: str, messages: List[Dict[str, str]], max_tokens: int = 400,
             temperature: float = 0.7, **kwargs: Any) -> str:
        headers = {
            "x-api-key": self.api_key,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        }
        body: Dict[str, Any] = {
            "model": self.model,
            "max_tokens": max_tokens,
            "messages": messages,
        }
        if system:
            body["system"] = system
        resp = post_with_retry(self.endpoint, headers, body, "Anthropic API")
        if resp.status_code != 200:
            raise AdapterError(f"Anthropic API {resp.status_code}: {resp.text[:300]}")
        try:
            data = resp.json()
        except ValueError as exc:
            raise AdapterError("Anthropic API returned an unexpected response") from exc
        return "".join(b.get("text", "") for b in data.get("content", []) if b.get("type") == "text").strip()
