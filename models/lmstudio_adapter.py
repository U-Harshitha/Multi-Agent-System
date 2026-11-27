from .openai_adapter import OpenAICompatAdapter


class LMStudioAdapter(OpenAICompatAdapter):
    """LM Studio's local server (OpenAI-compatible)."""

    provider = "lmstudio"
    default_base_url = "http://localhost:1234/v1"
