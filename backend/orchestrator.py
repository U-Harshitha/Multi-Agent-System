"""Courtroom trial orchestrator.

Runs the procedure defined in shared/courtroom.json step by step. Each step
names a speaking role; that role's agent sees its own brief plus the public
record so far and produces one turn."""
import time
import uuid
from typing import Any, Dict, Iterator, List, Optional

from agents.court_agent import CourtAgent
from agents.prompting import base_context, load_config, parse_verdict, resolve_roles
from evaluation.scorer import trial_metrics


class CourtroomOrchestrator:
    def __init__(self, case: Dict[str, Any], role_overrides: Optional[Dict[str, Dict[str, Any]]] = None,
                 config: Optional[Dict[str, Any]] = None):
        self.config = config or load_config()
        self.case = case
        self.roles = resolve_roles(self.config, case, role_overrides)
        self.agents = {rid: CourtAgent(role, self.config) for rid, role in self.roles.items()}
        self.ctx = base_context(self.config, case, self.roles)

    def public_roles(self) -> Dict[str, Any]:
        return {rid: {k: r.get(k) for k in ("id", "name", "title", "label", "side", "persona_id", "persona", "model", "look")}
                for rid, r in self.roles.items()}

    def run_stream(self, steps: Optional[List[str]] = None) -> Iterator[Dict[str, Any]]:
        trial_id = uuid.uuid4().hex[:12]
        procedure = [s for s in self.config["procedure"] if not steps or s["id"] in steps]
        transcript: List[Dict[str, Any]] = []
        verdict = None
        yield {"type": "start", "trial_id": trial_id, "case": self.case, "roles": self.public_roles(),
               "steps": [{"id": s["id"], "phase": s["phase"], "speaker": s["speaker"]} for s in procedure]}
        for i, step in enumerate(procedure):
            role = self.roles[step["speaker"]]
            yield {"type": "turn_start", "index": i, "step": step["id"], "phase": step["phase"], "speaker": role["id"]}
            t0 = time.time()
            out = self.agents[step["speaker"]].speak(step, transcript, self.ctx)
            turn = {
                "index": i, "step": step["id"], "phase": step["phase"], "speaker": role["id"],
                "name": role["name"], "label": role["label"], "side": role["side"], "text": out["text"],
                "model": role.get("model"), "fallback": out["fallback"], "error": out["error"],
                "seconds": round(time.time() - t0, 2),
            }
            transcript.append(turn)
            yield {"type": "turn", **turn}
            if step["id"] == "deliberate":
                verdict = parse_verdict(out["text"], self.case.get("verdicts", []))
                yield {"type": "verdict", "verdict": verdict}
        yield {"type": "done", "trial_id": trial_id, "verdict": verdict,
               "metrics": trial_metrics(transcript), "transcript": transcript}

    def run(self, steps: Optional[List[str]] = None) -> Dict[str, Any]:
        result: Dict[str, Any] = {}
        for event in self.run_stream(steps):
            if event["type"] == "start":
                result.update(trial_id=event["trial_id"], case=event["case"], roles=event["roles"])
            elif event["type"] == "done":
                result.update(verdict=event["verdict"], metrics=event["metrics"], transcript=event["transcript"])
        return result
