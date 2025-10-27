from typing import Dict, Any

def get_adapter(llm: str):
    if llm == "openai":
        from .openai_adapter import OpenAIAdapter
        return OpenAIAdapter()
    elif llm == "ollama":
        from .ollama_adapter import OllamaAdapter
        return OllamaAdapter()
    elif llm == "lmstudio":
        from .lmstudio_adapter import LMStudioAdapter
        return LMStudioAdapter()
    else:
        raise ValueError(f"Unknown LLM backend: {llm}")

class LLMAdapter:
    def generate(self, prompt: str) -> Dict[str, Any]:
        raise NotImplementedError
