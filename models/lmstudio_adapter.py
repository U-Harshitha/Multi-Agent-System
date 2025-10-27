from .base_adapter import LLMAdapter
import requests

class LMStudioAdapter(LLMAdapter):
    def __init__(self):
        self.endpoint = "http://localhost:1234/v1/completions"

    def generate(self, prompt: str):
        data = {"prompt": prompt, "max_tokens": 512}
        resp = requests.post(self.endpoint, json=data)
        result = resp.json()
        text = result.get("choices", [{}])[0].get("text", "")
        return {"text": text, "trace": [prompt, text], "confidence": 0.75}
