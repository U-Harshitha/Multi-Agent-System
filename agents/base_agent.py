from typing import Any, Dict, List, Optional
from models.base_adapter import get_adapter

class Agent:
    def __init__(self, name: str, role: str, bias: str, llm: str):
        self.name = name
        self.role = role
        self.bias = bias
        self.llm = llm
        self.adapter = get_adapter(llm)

    def answer(self, question: str) -> (str, List[str], float):
        prompt = f"Role: {self.role}\nBias: {self.bias}\nQuestion: {question}"
        response = self.adapter.generate(prompt)
        return response["text"], response["trace"], response["confidence"]

    def critique(self, answer: str) -> (str, List[str], float):
        prompt = f"Role: {self.role}\nBias: {self.bias}\nCritique: {answer}"
        response = self.adapter.generate(prompt)
        return response["text"], response["trace"], response["confidence"]

    def refine(self, question: str, prev_answer: str, critiques: List[Dict[str, Any]]) -> (str, List[str], float):
        prompt = f"Role: {self.role}\nBias: {self.bias}\nRefine: {prev_answer}\nCritiques: {critiques}\nQuestion: {question}"
        response = self.adapter.generate(prompt)
        return response["text"], response["trace"], response["confidence"]

    def arbitrate(self, question: str, answers: List[str]) -> (str, List[str], float, float):
        prompt = f"Arbitrate answers: {answers}\nQuestion: {question}"
        response = self.adapter.generate(prompt)
        # Assume response includes accuracy metric
        return response["text"], response["trace"], response["confidence"], response.get("accuracy", 0.0)
