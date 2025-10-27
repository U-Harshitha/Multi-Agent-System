import unittest
from evaluation.scorer import consensus_score, contradiction_penalty, hallucination_likelihood, agreement_matrix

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
        mat = agreement_matrix(["a", "b"])
        self.assertEqual(len(mat), 2)

if __name__ == "__main__":
    unittest.main()
