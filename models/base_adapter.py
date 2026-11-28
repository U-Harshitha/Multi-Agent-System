"""Model adapters.

Every courtroom role is backed by its own model configuration, e.g.

    {"provider": "anthropic", "model": "claude-opus-5-5"}
    {"provider": "openai_compat", "model": "plaintiff-lora", "base_url": "http://localhost:8001/v1"}
    {"provider": "ollama", "model": "llama3.1:8b"}
    {"provider": "mock"}

so that roles can later be pointed at separately fine-tuned models without
changing the orchestration code.
"""
from typing import Any, Dict, List, Optional, Tuple, Union


class AdapterError(RuntimeError):
    pass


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
