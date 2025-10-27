from .base_adapter import LLMAdapter
import os
import requests

class OpenAIAdapter(LLMAdapter):
    def __init__(self):
        self.api_key = os.getenv("OPENAI_API_KEY", "")
        self.endpoint = "https://api.openai.com/v1/chat/completions"

    def generate(self, prompt: str):
        # Minimal implementation, replace with streaming if needed
        headers = {"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"}
        data = {
            "model": "gpt-3.5-turbo",
            "messages": [{"role": "user", "content": prompt}],
            "temperature": 0.7
        }
        resp = requests.post(self.endpoint, headers=headers, json=data)
        result = resp.json()
        text = result["choices"][0]["message"]["content"]
        # Dummy trace/confidence
        return {"text": text, "trace": [prompt, text], "confidence": 0.8}
