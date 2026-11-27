import unittest

from agents.prompting import parse_verdict, render
from evaluation.scorer import agreement_matrix, consensus_score, contradiction_penalty, hallucination_likelihood, trial_metrics


class TestScoring(unittest.TestCase):
    def test_consensus(self):
        self.assertEqual(consensus_score(["yes", "yes"]), 1.0)
        self.assertEqual(consensus_score(["yes", "no"]), 0.0)

    def test_contradiction(self):
        self.assertEqual(contradiction_penalty(["yes", "no"]), 1.0)
        self.assertEqual(contradiction_penalty(["yes", "yes"]), 0.0)

    def test_hallucination(self):
        self.assertEqual(hallucination_likelihood(["a"], "q"), 0.2)

    def test_agreement_matrix(self):
        self.assertEqual(len(agreement_matrix(["a", "b"])), 2)

    def test_parse_verdict(self):
        opts = ["Guilty", "Not Guilty"]
        self.assertEqual(parse_verdict("...\nVERDICT: Not Guilty.", opts), "Not Guilty")
        self.assertEqual(parse_verdict("VERDICT: guilty", opts), "Guilty")
        self.assertIsNone(parse_verdict("no verdict here", opts))

    def test_render(self):
        ctx = {"a": {"b": ["x", "y"]}, "n": "N"}
        self.assertEqual(render("{{a.b.1}}-{{a.b|or}}-{{a.b|bullets}}-{{missing}}", ctx), "y-x or y-- x\n- y-")

    def test_trial_metrics(self):
        m = trial_metrics([
            {"speaker": "p", "side": "plaintiff", "text": "one two?"},
            {"speaker": "d", "side": "defendant", "text": "one two three four"},
        ])
        self.assertEqual(m["floor_balance"], 0.333)
        self.assertEqual(m["questions_by_role"]["p"], 1)


if __name__ == "__main__":
    unittest.main()
