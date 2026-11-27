from typing import Any, Dict, List, Optional

from models.base_adapter import LLMAdapter, get_adapter


class Agent:
    """A persona bound to its own model adapter."""

    def __init__(self, name: str, persona: str = "", model: Optional[Dict[str, Any]] = None,
                 adapter: Optional[LLMAdapter] = None):
        self.name = name
        self.persona = persona
        self.model_cfg = model or {"provider": "mock"}
        self.adapter = adapter or get_adapter(self.model_cfg)

    def respond(self, system: str, user: str, max_tokens: int = 400, **kwargs: Any) -> str:
        return self.adapter.chat(system, [{"role": "user", "content": user}], max_tokens=max_tokens, **kwargs)
