from typing import List, Dict, Any
from agents.base_agent import Agent
from models.base_adapter import get_adapter
from evaluation.scorer import (
    consensus_score, contradiction_penalty, hallucination_likelihood, agreement_matrix
)
import uuid

class DebateOrchestrator:
    def __init__(self, agent_configs: List[Dict[str, Any]]):
        self.agents = [Agent(**cfg) for cfg in agent_configs]
        self.arbiter = Agent(name="Arbiter", role="neutral arbiter", bias="none", llm="openai")

    def run_debate(self, question: str, rounds: int = 3) -> Dict[str, Any]:
        logs = {"rounds": [], "agents": {}, "arbiter": {}}
        agent_outputs = {}
        for agent in self.agents:
            agent_outputs[agent.name] = {"answers": [], "critiques": [], "refinements": []}
        # Round 1: Independent answers
        for agent in self.agents:
            answer, trace, conf = agent.answer(question)
            agent_outputs[agent.name]["answers"].append({"text": answer, "trace": trace, "confidence": conf})
        logs["rounds"].append({"answers": agent_outputs.copy()})
        # Round 2: Critique
        for agent in self.agents:
            critiques = []
            for other in self.agents:
                if other.name != agent.name:
                    critique, trace, conf = agent.critique(agent_outputs[other.name]["answers"][-1]["text"])
                    critiques.append({"target": other.name, "critique": critique, "trace": trace, "confidence": conf})
            agent_outputs[agent.name]["critiques"].append(critiques)
        logs["rounds"].append({"critiques": agent_outputs.copy()})
        # Round 3: Refinement
        for agent in self.agents:
            refinement, trace, conf = agent.refine(question, agent_outputs[agent.name]["answers"][-1]["text"], agent_outputs[agent.name]["critiques"][-1])
            agent_outputs[agent.name]["refinements"].append({"text": refinement, "trace": trace, "confidence": conf})
        logs["rounds"].append({"refinements": agent_outputs.copy()})
        # Arbiter
        verdict, trace, conf, accuracy = self.arbiter.arbitrate(question, [agent_outputs[a.name]["refinements"][-1]["text"] for a in self.agents])
        logs["arbiter"] = {
            "verdict": verdict,
            "trace": trace,
            "confidence": conf,
            "accuracy": accuracy
        }
        # Analytics
        logs["analytics"] = {
            "consensus": consensus_score([agent_outputs[a.name]["refinements"][-1]["text"] for a in self.agents]),
            "contradiction": contradiction_penalty([agent_outputs[a.name]["refinements"][-1]["text"] for a in self.agents]),
            "hallucination": hallucination_likelihood([agent_outputs[a.name]["refinements"][-1]["text"] for a in self.agents], question),
            "agreement_matrix": agreement_matrix([agent_outputs[a.name]["refinements"][-1]["text"] for a in self.agents])
        }
        return logs
