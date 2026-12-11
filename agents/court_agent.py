from typing import Any, Dict, List

from models.base_adapter import AdapterError, get_adapter

from .base_agent import Agent
from .prompting import build_prompts


class CourtAgent(Agent):
    """One courtroom participant (judge, counsel, witness, clerk, jury).

    Each agent only sees the parts of the case file its role is entitled to
    (``role["sees"]``): counsel get their own side's privileged theory and the
    legal authorities, witnesses get only their own memory, the jury only the record."""

    def __init__(self, role: Dict[str, Any], config: Dict[str, Any]):
        super().__init__(role["name"], role.get("persona", ""), role.get("model"))
        self.role = role
        self.role_id = role["id"]
        self.config = config

    def speak(self, tpl: Dict[str, Any], transcript: List[Dict[str, Any]], ctx: Dict[str, Any],
              extra: Dict[str, Any] = None, mock: str = None) -> Dict[str, Any]:
        prompts = build_prompts(self.config, self.role, tpl, transcript, ctx, extra, mock)
        max_tokens = int(tpl.get("max_words", 150) * 2.2) + 40
        ok, reason = self.adapter.available()
        fallback, error, text = False, None, ""
        if ok:
            try:
                text = self.respond(prompts["system"], prompts["user"], max_tokens=max_tokens, mock=prompts["mock"])
            except AdapterError as exc:
                error = str(exc)
            except Exception as exc:  # noqa: BLE001 - never let one role's model break the trial
                error = f"{type(exc).__name__}: {exc}"
        else:
            error = reason
        if not text:
            # Keep the trial moving: fall back to the scripted line and flag it.
            text = get_adapter("mock").chat("", [], mock=prompts["mock"])
            fallback = self.model_cfg.get("provider") != "mock"
        return {"text": text, "fallback": fallback, "error": error, "prompts": prompts}
