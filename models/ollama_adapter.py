from typing import Any, Dict, List

import requests

from .base_adapter import AdapterError, LLMAdapter


class OllamaAdapter(LLMAdapter):
    provider = "ollama"

    def __init__(self, model: str = None, **options: Any):
        super().__init__(model or "llama3.1:8b", **options)
        self.base_url = (options.get("base_url") or "http://localhost:11434").rstrip("/")

    def chat(self, system: str, messages: List[Dict[str, str]], max_tokens: int = 400,
             temperature: float = 0.7, **kwargs: Any) -> str:
        msgs = ([{"role": "system", "content": system}] if system else []) + list(messages)
        body = {"model": self.model, "messages": msgs, "stream": False,
                "options": {"temperature": temperature, "num_predict": max_tokens}}
        try:
            resp = requests.post(f"{self.base_url}/api/chat", json=body, timeout=300)
        except requests.RequestException as exc:
            raise AdapterError(f"ollama unreachable at {self.base_url}: {exc}") from exc
        if resp.status_code != 200:
            raise AdapterError(f"ollama {resp.status_code}: {resp.text[:300]}")
        return resp.json().get("message", {}).get("content", "").strip()
