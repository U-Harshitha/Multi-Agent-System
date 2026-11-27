import unittest

from agents.prompting import load_config
from backend.orchestrator import CourtroomOrchestrator

MOCK = {"provider": "mock"}


def all_mock(config):
    return {rid: {"model": MOCK} for rid in config["roles"]}


class TestCourtroom(unittest.TestCase):
    def setUp(self):
        self.config = load_config()

    def test_full_trial_with_mock_models(self):
        for case in self.config["cases"]:
            result = CourtroomOrchestrator(case, all_mock(self.config)).run()
            self.assertEqual(len(result["transcript"]), len(self.config["procedure"]))
            self.assertIn(result["verdict"], case["verdicts"])
            for turn in result["transcript"]:
                self.assertNotIn("{{", turn["text"], turn["step"])
                self.assertFalse(turn["fallback"])

    def test_unavailable_model_falls_back(self):
        case = self.config["cases"][0]
        overrides = {"judge": {"model": {"provider": "openai", "api_key": ""}}}
        orch = CourtroomOrchestrator(case, overrides)
        orch.agents["judge"].adapter.api_key = ""
        result = orch.run(steps=["open_court"])
        self.assertTrue(result["transcript"][0]["fallback"])

    def test_information_asymmetry(self):
        case = self.config["cases"][0]
        orch = CourtroomOrchestrator(case, all_mock(self.config))
        step = next(s for s in self.config["procedure"] if s["id"] == "deliberate")
        jury = orch.agents["jury"].build_prompts(step, [], orch.ctx)["system"]
        defense = orch.agents["defense_counsel"].build_prompts(step, [], orch.ctx)["system"]
        self.assertNotIn(case["plaintiff_theory"], jury)
        self.assertNotIn(case["plaintiff_theory"], defense)
        self.assertIn(case["defense_theory"], defense)

    def test_persona_override(self):
        case = self.config["cases"][1]
        orch = CourtroomOrchestrator(case, {"judge": {"persona_id": "brisk"}})
        self.assertEqual(orch.roles["judge"]["persona_id"], "brisk")
        self.assertEqual(orch.roles["plaintiff_counsel"]["title"], "Counsel for the Prosecution")
        self.assertEqual(orch.roles["plaintiff_witness"]["name"], case["plaintiff_witness"]["name"])


if __name__ == "__main__":
    unittest.main()
