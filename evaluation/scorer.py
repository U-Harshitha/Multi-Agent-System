from typing import List
import numpy as np

def consensus_score(answers: List[str]) -> float:
    # Dummy: higher if answers are similar
    return float(len(set(answers)) == 1)

def contradiction_penalty(answers: List[str]) -> float:
    # Dummy: higher if answers contradict
    return float(len(set(answers)) > 1)

def hallucination_likelihood(answers: List[str], question: str) -> float:
    # Dummy: always 0.2
    return 0.2

def agreement_matrix(answers: List[str]):
    # Dummy: identity matrix
    n = len(answers)
    return np.eye(n).tolist()
