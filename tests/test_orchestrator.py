import unittest

from agents.prompting import check_citations, load_config, load_law, parse_objection
from backend.orchestrator import CourtroomOrchestrator

MOCK = {"provider": "mock"}


def all_mock(config):
    return {rid: {"model": MOCK} for rid in config["roles"]}


class TestCourtroom(unittest.TestCase):
    def setUp(self):
        self.config = load_config()

    def test_full_trial_every_case(self):
        for case in self.config["cases"]:
            result = CourtroomOrchestrator(case, all_mock(self.config)).run()
            self.assertIn(result["verdict"], case["verdicts"], case["id"])
            kinds = {t["kind"] for t in result["transcript"]}
            self.assertTrue({"speech", "question", "answer", "objection", "ruling"} <= kinds, case["id"])
            for turn in result["transcript"]:
                self.assertNotIn("{{", turn["text"], (case["id"], turn["step"]))
                self.assertFalse(turn["fallback"])

    def test_objection_flow(self):
        case = self.config["cases"][0]
        t = CourtroomOrchestrator(case, all_mock(self.config)).run()["transcript"]
        rulings = [x["ruling"] for x in t if x["kind"] == "ruling"]
        self.assertEqual(rulings, ["overruled", "sustained"])
        i = next(i for i, x in enumerate(t) if x.get("ruling") == "sustained")
        self.assertEqual(t[i + 1]["kind"], "question")  # rephrased after a sustained objection
        self.assertTrue(t[i + 1]["text"].startswith("I'll rephrase"))

    def test_india_bench_trial(self):
        case = next(c for c in self.config["cases"] if c["system"] == "india")
        orch = CourtroomOrchestrator(case, all_mock(self.config))
        result = orch.run()
        speakers = {t["speaker"] for t in result["transcript"]}
        self.assertNotIn("jury", speakers)
        self.assertEqual(result["transcript"][-1]["speaker"], "judge")
        self.assertEqual(orch.roles["judge"]["name"], "Smt. Kavitha Menon")
        self.assertIn("Examination-in-chief", result["transcript"][5]["phase"] + result["transcript"][4]["phase"])

    def test_unavailable_model_falls_back(self):
        case = self.config["cases"][0]
        orch = CourtroomOrchestrator(case, {"judge": {"model": {"provider": "openai"}}})
        orch.agents["judge"].adapter.api_key = ""
        step = next(s for s in orch.procedure if s["id"] == "open_court")
        out = orch.turn("judge", step, [])
        self.assertTrue(out["fallback"])

    def test_information_asymmetry_and_grounding(self):
        case = self.config["cases"][0]
        orch = CourtroomOrchestrator(case, all_mock(self.config))
        step = next(s for s in orch.procedure if s["id"] == "deliberate")
        jury = orch.agents["jury"].speak(step, [], orch.ctx)["prompts"]["system"]
        defense = orch.agents["defense_counsel"].speak(step, [], orch.ctx)["prompts"]["system"]
        self.assertNotIn(case["plaintiff_theory"], jury)
        self.assertNotIn(case["plaintiff_theory"], defense)
        self.assertIn(case["defense_theory"], defense)
        self.assertIn("Restatement (Second) of Torts § 343", defense)
        self.assertNotIn("Restatement", jury)

    def test_citation_check(self):
        law = load_law()
        c = check_citations("Under BNS s. 303 and IPC section 420, see AIR 1999 SC 123.", law, "india")
        verified = {x["key"]: x["verified"] for x in c}
        self.assertTrue(verified["s:303"])
        self.assertFalse(verified["s:420"])
        self.assertFalse(next(v for k, v in verified.items() if k.startswith("p:")))
        us = check_citations("Fed. R. Evid. 611(c) and § 343A apply.", law, "us")
        self.assertTrue(all(x["verified"] for x in us))

    def test_parse_objection(self):
        self.assertEqual(parse_objection("OBJECTION: hearsay - she is repeating Rahul", "Your Honour"),
                         "Objection, Your Honour. Hearsay. She is repeating Rahul")
        self.assertIsNone(parse_objection("NO OBJECTION", "Your Honor"))

    def test_persona_override_changes_mock_outcome_seed(self):
        case = self.config["cases"][1]
        orch = CourtroomOrchestrator(case, {"judge": {"persona_id": "brisk"}})
        self.assertEqual(orch.roles["judge"]["persona_id"], "brisk")
        self.assertEqual(orch.roles["plaintiff_counsel"]["title"], "Counsel for the Prosecution")


if __name__ == "__main__":
    unittest.main()
