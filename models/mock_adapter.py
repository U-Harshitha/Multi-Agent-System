from typing import Any, Dict, List, Tuple

from .base_adapter import LLMAdapter


class MockAdapter(LLMAdapter):
    """Offline adapter: returns the scripted line the orchestrator supplies.

    Lets the whole trial run with no API keys (demos, tests, CI)."""

    provider = "mock"

    def available(self) -> Tuple[bool, str]:
        return True, ""

    def chat(self, system: str, messages: List[Dict[str, str]], max_tokens: int = 400,
             temperature: float = 0.7, **kwargs: Any) -> str:
        mock = kwargs.get("mock")
        if mock:
            return mock
        return "I have nothing further to add at this time."
