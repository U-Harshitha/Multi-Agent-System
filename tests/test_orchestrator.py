import unittest
from backend.orchestrator import DebateOrchestrator

class TestOrchestrator(unittest.TestCase):
    def test_debate(self):
        agents = [
            {"name": "A", "role": "Pro", "bias": "Opt", "llm": "openai"},
            {"name": "B", "role": "Con", "bias": "Skept", "llm": "ollama"}
        ]
        orchestrator = DebateOrchestrator(agents)
        result = orchestrator.run_debate("Is AI safe?", 2)
        self.assertIn("arbiter", result)
        self.assertIn("analytics", result)

if __name__ == "__main__":
    unittest.main()
