"""Model adapters.

Every courtroom role is backed by its own model configuration, e.g.

    {"provider": "anthropic", "model": "claude-opus-5-5"}
    {"provider": "openai_compat", "model": "plaintiff-lora", "base_url": "http://localhost:8001/v1"}
    {"provider": "ollama", "model": "llama3.1:8b"}
    {"provider": "mock"}

so that roles can later be pointed at separately fine-tuned models without
changing the orchestration code.
"""
import os
import time
from typing import Any, Dict, List, Optional, Tuple, Union


class AdapterError(RuntimeError):
    pass


def model_timeout() -> float:
    try:
        return float(os.getenv("COURT_MODEL_TIMEOUT", "40"))
    except ValueError:
        return 40.0


def post_with_retry(url: str, headers: Dict[str, str], body: Dict[str, Any], label: str, retry: bool = True):
    """POST to a model API. One retry on rate limits and transient server errors,
    waiting at most a few seconds so a visitor is never left hanging."""
    import requests  # local import keeps the module importable without requests

    for attempt in range(2):
        try:
            resp = requests.post(url, headers=headers, json=body, timeout=model_timeout())
        except requests.Timeout as exc:
            raise AdapterError(f"{label} timed out") from exc
        except requests.RequestException as exc:
            raise AdapterError(f"{label} unreachable: {exc}") from exc
        if resp.status_code in (429, 500, 502, 503, 529) and attempt == 0 and retry:
            try:
                wait = float(resp.headers.get("retry-after", "2"))
            except ValueError:
                wait = 2.0
            if wait <= 6:
                time.sleep(max(0.5, wait))
                continue
        return resp
    return resp


class LLMAdapter:
    provider = "base"

    def __init__(self, model: Optional[str] = None, **options: Any):
        self.model = model
        self.options = options

    def available(self) -> Tuple[bool, str]:
        """Return (ok, reason) without making a network call."""
        return True, ""

    def chat(
        self,
        system: str,
        messages: List[Dict[str, str]],
        max_tokens: int = 400,
        temperature: float = 0.7,
        **kwargs: Any,
    ) -> str:
        raise NotImplementedError

    # Backwards-compatible single-prompt interface used by the original debate code.
    def generate(self, prompt: str) -> Dict[str, Any]:
        text = self.chat("", [{"role": "user", "content": prompt}])
        return {"text": text, "trace": [prompt, text], "confidence": 0.75}


def _registry():
    from .anthropic_adapter import AnthropicAdapter
    from .lmstudio_adapter import LMStudioAdapter
    from .mock_adapter import MockAdapter
    from .ollama_adapter import OllamaAdapter
    from .openai_adapter import GroqAdapter, OpenAIAdapter, OpenAICompatAdapter

    return {
        "anthropic": AnthropicAdapter,
        "openai": OpenAIAdapter,
        "groq": GroqAdapter,
        "openai_compat": OpenAICompatAdapter,  # vLLM / TGI / any OpenAI-compatible server (fine-tuned models)
        "lmstudio": LMStudioAdapter,
        "ollama": OllamaAdapter,
        "mock": MockAdapter,
    }


PROVIDERS = ["anthropic", "groq", "openai", "openai_compat", "lmstudio", "ollama", "mock"]


def get_adapter(cfg: Union[str, Dict[str, Any], None]) -> LLMAdapter:
    if cfg is None:
        cfg = {"provider": "mock"}
    if isinstance(cfg, str):
        cfg = {"provider": cfg}
    cfg = dict(cfg)
    provider = cfg.pop("provider", "mock")
    cfg.pop("tier", None)
    registry = _registry()
    if provider not in registry:
        raise ValueError(f"Unknown LLM backend: {provider}")
    model = cfg.pop("model", None)
    return registry[provider](model=model, **cfg)
