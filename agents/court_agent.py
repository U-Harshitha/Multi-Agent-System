from typing import Any, Dict, List

from models.base_adapter import AdapterError, get_adapter

from .base_agent import Agent
from .prompting import build_brief, format_transcript, render


class CourtAgent(Agent):
    """One courtroom participant (judge, counsel, witness, clerk, jury).

    Each agent only sees the parts of the case file its role is entitled to
    (``role["sees"]``): counsel get their own side's privileged theory,
    witnesses get only their own memory, the jury gets only the record."""

    def __init__(self, role: Dict[str, Any], config: Dict[str, Any]):
        super().__init__(role["name"], role.get("persona", ""), role.get("model"))
        self.role = role
        self.role_id = role["id"]
        self.config = config

    def build_prompts(self, step: Dict[str, Any], transcript: List[Dict[str, Any]],
                      ctx: Dict[str, Any]) -> Dict[str, str]:
        local = dict(ctx, role=self.role, persona=self.role.get("persona", ""))
        local["brief"] = build_brief(self.config, self.role, local)
        system = render(self.config["prompts"]["system"], local)
        local.update(
            step=step,
            instruction=render(step["instruction"], local),
            transcript=format_transcript(transcript),
        )
        user = render(self.config["prompts"]["turn"], local)
        mock = render(step.get("mock", ""), local)
        return {"system": system, "user": user, "mock": mock}

    def speak(self, step: Dict[str, Any], transcript: List[Dict[str, Any]], ctx: Dict[str, Any]) -> Dict[str, Any]:
        prompts = self.build_prompts(step, transcript, ctx)
        max_tokens = int(step.get("max_words", 150) * 2.2) + 40
        ok, reason = self.adapter.available()
        fallback, error = False, None
        text = ""
        if ok:
            try:
                text = self.respond(prompts["system"], prompts["user"], max_tokens=max_tokens, mock=prompts["mock"])
            except AdapterError as exc:
                error = str(exc)
        else:
            error = reason
        if not text:
            # Keep the trial moving: fall back to the scripted line and flag it.
            text = get_adapter("mock").chat("", [], mock=prompts["mock"])
            fallback = self.model_cfg.get("provider") != "mock"
        return {"text": text, "fallback": fallback, "error": error, "prompts": prompts}
