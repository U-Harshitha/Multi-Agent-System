"""Courtroom trial orchestrator.

Runs the procedure of the case's legal system (shared/courtroom.json → systems).
Speech steps are one turn. Examination steps loop: the examiner asks one question,
opposing counsel may object, the judge rules, a sustained objection forces a
rephrase, the witness answers, until "No further questions" or max_rounds.
frontend/src/engine/runner.ts implements the same loop for the browser."""
import time
import uuid
from typing import Any, Dict, Iterator, List, Optional

from agents.court_agent import CourtAgent
from agents.prompting import (base_context, check_citations, ends_exam, exam_extra, exam_mock, is_sustained, micro_template,
                              load_config, load_law, parse_objection, parse_verdict, render, resolve_roles,
                              system_of)
from evaluation.scorer import trial_metrics


class CourtroomOrchestrator:
    def __init__(self, case: Dict[str, Any], role_overrides: Optional[Dict[str, Dict[str, Any]]] = None,
                 config: Optional[Dict[str, Any]] = None, objections: bool = True):
        self.config = config or load_config()
        self.law = load_law()
        self.case = case
        self.system = system_of(self.config, case)
        self.roles = resolve_roles(self.config, case, role_overrides)
        self.agents = {rid: CourtAgent(role, self.config) for rid, role in self.roles.items()}
        self.ctx = base_context(self.config, case, self.roles, self.law)
        self.objections = objections and self.system.get("objections", True)

    @property
    def procedure(self) -> List[Dict[str, Any]]:
        return self.system["procedure"]

    def public_roles(self) -> Dict[str, Any]:
        keys = ("id", "name", "title", "label", "side", "persona_id", "persona", "model", "look")
        return {rid: {k: r.get(k) for k in keys} for rid, r in self.roles.items()}

    # One turn by `speaker` from template `tpl`.
    def turn(self, speaker: str, tpl: Dict[str, Any], transcript: List[Dict[str, Any]], extra: Dict[str, Any] = None,
             mock: str = None) -> Dict[str, Any]:
        return self.agents[speaker].speak(tpl, transcript, self.ctx, extra, mock)

    def micro(self, step: Dict[str, Any], name: str, state: Dict[str, Any], speaker: str,
              transcript: List[Dict[str, Any]]) -> Dict[str, Any]:
        tpl = dict(micro_template(self.config, self.system, name), phase=render(step["phase"], self.ctx))
        mock = exam_mock(step, name, state.get("round", 1))
        return self.turn(speaker, tpl, transcript, exam_extra(self.config, step, self.roles, state), mock)

    def run_stream(self) -> Iterator[Dict[str, Any]]:
        trial_id = uuid.uuid4().hex[:12]
        transcript: List[Dict[str, Any]] = []
        verdict = None
        address = self.system["address"]
        yield {"type": "start", "trial_id": trial_id, "case": self.case, "system": self.system["id"],
               "roles": self.public_roles()}

        def record(speaker, phase, out, kind, step_id, on_stand=None, text=None, **more):
            role = self.roles[speaker]
            t = {"index": len(transcript), "step": step_id, "phase": phase, "speaker": speaker, "name": role["name"],
                 "label": role["label"], "side": role["side"], "kind": kind, "on_stand": on_stand,
                 "text": (text or out["text"]).strip(), "model": role.get("model"), "fallback": out["fallback"],
                 "error": out["error"], **more}
            t["citations"] = check_citations(t["text"], self.law, self.system["id"])
            transcript.append(t)
            return t

        for step in self.procedure:
            phase = render(step["phase"], self.ctx)
            if step.get("type") == "exam":
                state = {"round": 1, "last_question": "", "objection": ""}
                w = step["witness"]
                for rnd in range(1, step["max_rounds"] + 1):
                    state.update(round=rnd, objection="")
                    q = record(step["examiner"], phase, self.micro(step, "question", state, step["examiner"], transcript),
                               "question", step["id"], w)
                    yield {"type": "turn", **q}
                    if ends_exam(q["text"]):
                        break
                    state["last_question"] = q["text"]
                    if self.objections:
                        chk = self.micro(step, "objection_check", state, step["opponent"], transcript)
                        objection = parse_objection(chk["text"], address)
                        if objection:
                            o = record(step["opponent"], phase, chk, "objection", step["id"], w, text=objection)
                            yield {"type": "turn", **o}
                            state["objection"] = objection
                            r_out = self.micro(step, "ruling", state, "judge", transcript)
                            sustained = is_sustained(r_out["text"])
                            r = record("judge", phase, r_out, "ruling", step["id"], w,
                                       ruling="sustained" if sustained else "overruled")
                            yield {"type": "turn", **r}
                            if sustained:
                                q2 = record(step["examiner"], phase,
                                            self.micro(step, "rephrase", state, step["examiner"], transcript),
                                            "question", step["id"], w)
                                yield {"type": "turn", **q2}
                                state["last_question"] = q2["text"]
                    a = record(w, phase, self.micro(step, "answer", state, w, transcript), "answer", step["id"], w)
                    yield {"type": "turn", **a}
            else:
                tpl = dict(step, phase=phase)
                t = record(step["speaker"], phase, self.turn(step["speaker"], tpl, transcript), "speech", step["id"],
                           step.get("on_stand"))
                yield {"type": "turn", **t}
                if step.get("verdict"):
                    verdict = parse_verdict(t["text"], self.case.get("verdicts", []))
                    yield {"type": "verdict", "verdict": verdict}
        yield {"type": "done", "trial_id": trial_id, "verdict": verdict,
               "metrics": trial_metrics(transcript), "transcript": transcript}

    def run(self) -> Dict[str, Any]:
        result: Dict[str, Any] = {}
        for event in self.run_stream():
            if event["type"] == "start":
                result.update(trial_id=event["trial_id"], case=event["case"], roles=event["roles"])
            elif event["type"] == "done":
                result.update(verdict=event["verdict"], metrics=event["metrics"], transcript=event["transcript"])
        return result
