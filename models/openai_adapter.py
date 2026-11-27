import os
from typing import Any, Dict, List, Tuple

import requests

from .base_adapter import AdapterError, LLMAdapter


class OpenAICompatAdapter(LLMAdapter):
    """Any server speaking the OpenAI chat-completions API.

    This is the intended path for per-role fine-tuned models: serve one base
    model with several LoRA adapters on vLLM and point each role at its own
    adapter name, e.g. {"provider": "openai_compat", "model": "defense-lora",
    "base_url": "http://localhost:8001/v1"}."""

    provider = "openai_compat"
    default_base_url = "http://localhost:8001/v1"
    api_key_env = "OPENAI_COMPAT_API_KEY"
    requires_key = False

    def __init__(self, model: str = None, **options: Any):
        super().__init__(model or "local-model", **options)
        self.base_url = (options.get("base_url") or self.default_base_url).rstrip("/")
        self.api_key = options.get("api_key") or os.getenv(self.api_key_env, "")

    def available(self) -> Tuple[bool, str]:
        if self.requires_key and not self.api_key:
            return False, f"{self.api_key_env} is not set"
        return True, ""

    def chat(self, system: str, messages: List[Dict[str, str]], max_tokens: int = 400,
             temperature: float = 0.7, **kwargs: Any) -> str:
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        msgs = ([{"role": "system", "content": system}] if system else []) + list(messages)
        body = {"model": self.model, "messages": msgs, "temperature": temperature, "max_tokens": max_tokens}
        try:
            resp = requests.post(f"{self.base_url}/chat/completions", headers=headers, json=body, timeout=180)
        except requests.RequestException as exc:
            raise AdapterError(f"{self.provider} unreachable at {self.base_url}: {exc}") from exc
        if resp.status_code != 200:
            raise AdapterError(f"{self.provider} {resp.status_code}: {resp.text[:300]}")
        return resp.json()["choices"][0]["message"]["content"].strip()


class OpenAIAdapter(OpenAICompatAdapter):
    provider = "openai"
    default_base_url = "https://api.openai.com/v1"
    api_key_env = "OPENAI_API_KEY"
    requires_key = True

    def __init__(self, model: str = None, **options: Any):
        super().__init__(model or "gpt-4o-mini", **options)
