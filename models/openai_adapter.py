import logging
import os
import re
import threading
from typing import Any, Dict, List, Optional, Tuple

from .base_adapter import AdapterError, LLMAdapter, post_with_retry

log = logging.getLogger("courtroom.models")

# Models the provider has rejected as unknown or retired, per process: (base_url, model) -> reason.
_DEAD: Dict[Tuple[str, str], str] = {}
_DEAD_LOCK = threading.Lock()
_REFUSAL = re.compile(r"^\W*(I['’]?m sorry|I am sorry|sorry, (but )?I can|I can(?:not|['’]t) (?:help|comply|assist|do that|provide))", re.I)
_MODEL_GONE = re.compile(r"decommission|deprecat|not.?found|does not exist|no longer|not supported|invalid.?model|unknown model", re.I)


def _error_code(resp) -> str:
    try:
        err = resp.json().get("error", {})
        return str(err.get("code") or err.get("type") or "")[:60] if isinstance(err, dict) else ""
    except ValueError:
        return ""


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

    default_fallbacks: List[str] = []

    def __init__(self, model: str = None, **options: Any):
        super().__init__(model or "local-model", **options)
        self.base_url = (options.get("base_url") or self.default_base_url).rstrip("/")
        self.api_key = options.get("api_key") or os.getenv(self.api_key_env, "")
        env = [m.strip() for m in os.getenv("COURT_MODEL_FALLBACKS", "").split(",") if m.strip()]
        self.fallbacks = list(options["fallbacks"]) if "fallbacks" in options else (env or list(self.default_fallbacks))
        self.last_model: Optional[str] = None

    def candidates(self) -> List[str]:
        """The configured model first, then fallbacks, skipping models the provider has retired."""
        out = []
        for m in [self.model] + list(self.fallbacks):
            if m and m not in out and (self.base_url, m) not in _DEAD:
                out.append(m)
        return out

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
        models = self.candidates()
        if not models:
            raise AdapterError(f"{self.provider} 404 model_not_found: every configured model was rejected")
        busy = None
        for i, model in enumerate(models):
            body = {"model": model, "messages": msgs, "temperature": temperature, "max_tokens": max_tokens}
            if "gpt-oss" in model:
                # Reasoning models spend tokens thinking first; keep it short and leave room for the answer.
                body.update(reasoning_effort="low", max_tokens=max_tokens + 1024)
            # Only the last candidate waits and retries on a rate limit; otherwise move on to the next model.
            resp = post_with_retry(f"{self.base_url}/chat/completions", headers, body, self.provider,
                                   retry=i == len(models) - 1)
            if resp.status_code in (400, 404) and _MODEL_GONE.search(resp.text or "") and "model" in (resp.text or "").lower():
                # The provider retired or does not know this model: remember that and try the next one.
                with _DEAD_LOCK:
                    _DEAD[(self.base_url, model)] = f"{resp.status_code} {_error_code(resp)}".strip()
                log.warning("%s rejected model %s (%s); trying a fallback", self.provider, model, resp.text[:200])
                continue
            if resp.status_code == 429:
                # This model's rate limit is spent: each model has its own, so try the next one.
                busy = resp
                continue
            if resp.status_code != 200:
                raise AdapterError(f"{self.provider} {resp.status_code} {_error_code(resp)}: {resp.text[:300]}")
            try:
                text = resp.json()["choices"][0]["message"].get("content") or ""
            except (ValueError, KeyError, IndexError, TypeError) as exc:
                raise AdapterError(f"{self.provider} returned an unexpected response") from exc
            text = re.sub(r"<think>.*?(</think>|$)", "", text, flags=re.S).strip()
            if not text or (len(text) < 160 and _REFUSAL.search(text)):
                # An empty reply or a misfired refusal (it happens on role-play): let another model try.
                log.warning("%s model %s gave no usable reply: %r", self.provider, model, text[:80])
                busy = busy or resp
                continue
            self.last_model = model
            return text
        if busy is not None and busy.status_code == 429:
            raise AdapterError(f"{self.provider} 429 rate_limited: {busy.text[:200]}")
        if busy is not None:
            raise AdapterError(f"{self.provider} declined to answer")
        raise AdapterError(f"{self.provider} 404 model_not_found: every configured model was rejected")


class OpenAIAdapter(OpenAICompatAdapter):
    provider = "openai"
    default_base_url = "https://api.openai.com/v1"
    api_key_env = "OPENAI_API_KEY"
    requires_key = True

    def __init__(self, model: str = None, **options: Any):
        super().__init__(model or "gpt-4o-mini", **options)


class GroqAdapter(OpenAICompatAdapter):
    """Groq's hosted open models (OpenAI-compatible API)."""

    provider = "groq"
    default_base_url = "https://api.groq.com/openai/v1"
    api_key_env = "GROQ_API_KEY"
    requires_key = True

    # Used automatically if a configured model is retired (Groq retires models often).
    default_fallbacks = ["openai/gpt-oss-20b", "openai/gpt-oss-120b"]

    def __init__(self, model: str = None, **options: Any):
        super().__init__(model or "openai/gpt-oss-20b", **options)
