from typing import Any, Dict, List

import numpy as np


def consensus_score(answers: List[str]) -> float:
    return float(len(set(answers)) == 1)


def contradiction_penalty(answers: List[str]) -> float:
    return float(len(set(answers)) > 1)


def hallucination_likelihood(answers: List[str], question: str) -> float:
    # Placeholder until a grounding check against the case file is added.
    return 0.2


def agreement_matrix(answers: List[str]):
    n = len(answers)
    return np.eye(n).tolist()


def trial_metrics(transcript: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Simple per-trial statistics: who held the floor, and how often a model fell back."""
    words_by_side: Dict[str, int] = {}
    words_by_role: Dict[str, int] = {}
    questions_by_role: Dict[str, int] = {}
    for t in transcript:
        n = len(t["text"].split())
        words_by_side[t["side"]] = words_by_side.get(t["side"], 0) + n
        words_by_role[t["speaker"]] = words_by_role.get(t["speaker"], 0) + n
        questions_by_role[t["speaker"]] = questions_by_role.get(t["speaker"], 0) + t["text"].count("?")
    objections: Dict[str, Dict[str, int]] = {}
    for i, t in enumerate(transcript):
        if t.get("kind") == "objection":
            o = objections.setdefault(t["side"], {"raised": 0, "sustained": 0})
            o["raised"] += 1
            nxt = transcript[i + 1] if i + 1 < len(transcript) else {}
            if nxt.get("ruling") == "sustained":
                o["sustained"] += 1
    cites = [c for t in transcript for c in t.get("citations", [])]
    p, d = words_by_side.get("plaintiff", 0), words_by_side.get("defendant", 0)
    return {
        "turns": len(transcript),
        "words_by_side": words_by_side,
        "words_by_role": words_by_role,
        "questions_by_role": questions_by_role,
        "floor_balance": round(p / (p + d), 3) if p + d else None,
        "fallback_turns": sum(1 for t in transcript if t.get("fallback")),
        "objections": objections,
        "citations": {"total": len(cites), "verified": sum(1 for c in cites if c["verified"]),
                      "unverified": sorted({c["text"] for c in cites if not c["verified"]})},
    }
