"""Production guards: request validation and rate limiting.

Everything a browser sends is untrusted. Custom cases and role overrides are
normalised to a known shape with length caps before they reach a prompt, and
on a public deployment (COURT_PUBLIC=1) clients cannot choose the model,
provider or endpoint a role uses: the server decides.
"""
import json
import threading
import time
from collections import deque
from typing import Any, Deque, Dict, List, Optional, Tuple

from models.base_adapter import PROVIDERS

MAX_CASE_CHARS = 40_000
WITNESS_KEYS = ("name", "label", "role", "knowledge", "testimony", "weakness", "weakness_q", "admission", "admitted")
TEXT_KEYS = ("title", "docket", "kind", "plaintiff", "defendant", "standard", "summary", "plaintiff_theory",
             "defense_theory", "elements", "next_step")
DEFAULT_VERDICTS = {
    "us": ["For the Plaintiff", "For the Defendant"],
    "india": ["Suit decreed", "Suit dismissed"],
    "debate": ["The motion carries", "The motion falls"],
}
DEFAULT_SIDES = {
    "debate": {"plaintiff": "Proposition", "defendant": "Opposition"},
}


class GuardError(ValueError):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def _text(v: Any, limit: int) -> str:
    if v is None:
        return ""
    if not isinstance(v, (str, int, float)):
        return ""
    return str(v).strip()[:limit]


def _lines(v: Any, items: int = 20, limit: int = 600) -> List[str]:
    if isinstance(v, str):
        v = v.split("\n")
    if not isinstance(v, list):
        return []
    return [t for t in (_text(x, limit) for x in v) if t][:items]


def normalize_case(case: Any, config: Dict[str, Any]) -> Dict[str, Any]:
    """A custom case from the browser, reduced to the fields the engine uses."""
    if not isinstance(case, dict):
        raise GuardError(422, "The case must be a JSON object.")
    if len(json.dumps(case, ensure_ascii=False)) > MAX_CASE_CHARS:
        raise GuardError(413, "The case file is too long. Keep it under about 40,000 characters.")
    system = case.get("system") if case.get("system") in config["systems"] else "us"
    out: Dict[str, Any] = {"id": _text(case.get("id"), 64) or "custom", "system": system}
    for k in TEXT_KEYS:
        out[k] = _text(case.get(k), 4000)
    out["title"] = out["title"] or f"{out['plaintiff'] or 'Plaintiff'} v. {out['defendant'] or 'Defendant'}"
    out["facts"] = _lines(case.get("facts"))
    out["evidence"] = _lines(case.get("evidence"))
    sides = case.get("sides") if isinstance(case.get("sides"), dict) else {}
    default_sides = DEFAULT_SIDES.get(system, {"plaintiff": "Plaintiff", "defendant": "Defendant"})
    out["sides"] = {k: _text(sides.get(k), 40) or default_sides[k] for k in ("plaintiff", "defendant")}
    verdicts = _lines(case.get("verdicts"), items=4, limit=80)
    out["verdicts"] = verdicts if len(verdicts) >= 2 else DEFAULT_VERDICTS.get(system, DEFAULT_VERDICTS["us"])
    for w in ("plaintiff_witness", "defense_witness"):
        src = case.get(w) if isinstance(case.get(w), dict) else {}
        person = {k: _text(src.get(k), 3000) for k in WITNESS_KEYS}
        person["name"] = person["name"] or ("Witness for the " + out["sides"]["plaintiff" if w.startswith("p") else "defendant"])
        person["label"] = person["label"][:40] or "THE WITNESS"
        person["testimony"] = person["testimony"] or person["knowledge"]
        out[w] = person
    auths = case.get("authorities")
    if isinstance(auths, list):
        out["authorities"] = [_text(a, 60) for a in auths if isinstance(a, str)][:12]
    return out


def normalize_overrides(roles: Any, config: Dict[str, Any], public: bool) -> Dict[str, Dict[str, Any]]:
    """Per-role persona and name choices. Model choices are honoured only when not public."""
    if not isinstance(roles, dict):
        return {}
    out: Dict[str, Dict[str, Any]] = {}
    for rid, ov in roles.items():
        if rid not in config["roles"] or not isinstance(ov, dict):
            continue
        clean: Dict[str, Any] = {}
        if ov.get("persona_id"):
            clean["persona_id"] = _text(ov["persona_id"], 40)
        if ov.get("persona"):
            clean["persona"] = _text(ov["persona"], 800)
        if ov.get("name"):
            clean["name"] = _text(ov["name"], 60)
        m = ov.get("model")
        if not public and isinstance(m, dict) and m.get("provider") in PROVIDERS:
            model = {"provider": m["provider"]}
            for k, n in (("model", 120), ("tier", 20), ("base_url", 300)):
                if m.get(k):
                    model[k] = _text(m[k], n)
            clean["model"] = model
        out[rid] = clean
    return out


def normalize_transcript(turns: Any, limit: int = 80) -> List[Dict[str, str]]:
    if not isinstance(turns, list):
        return []
    out = []
    for t in turns[-limit:]:
        if isinstance(t, dict):
            out.append({"label": _text(t.get("label"), 60), "text": _text(t.get("text"), 3000)})
    return out


class RateLimiter:
    """In-memory sliding windows: per client per minute and per day, plus a global daily cap.
    One process per service (Render free plan), so memory is the right store."""

    def __init__(self, per_minute: int, per_day: int, global_day: int):
        self.per_minute, self.per_day, self.global_day = per_minute, per_day, global_day
        self.hits: Dict[str, Tuple[Deque[float], Deque[float]]] = {}
        self.global_hits: Deque[float] = deque()
        self.lock = threading.Lock()

    @property
    def enabled(self) -> bool:
        return bool(self.per_minute or self.per_day or self.global_day)

    def check(self, client: str, cost: int = 1, now: Optional[float] = None) -> Optional[Tuple[int, str]]:
        """Record `cost` hits for `client`; return (retry_after_seconds, message) when over a limit."""
        if not self.enabled:
            return None
        now = time.time() if now is None else now
        with self.lock:
            minute, day = self.hits.setdefault(client, (deque(), deque()))
            for q, span in ((minute, 60), (day, 86400), (self.global_hits, 86400)):
                while q and q[0] <= now - span:
                    q.popleft()
            if self.global_day and len(self.global_hits) + cost > self.global_day:
                return int(self.global_hits[0] + 86400 - now) + 1, \
                    "The courtroom has reached its daily limit of live model calls. Try again tomorrow, or use the scripted demo."
            if self.per_day and len(day) + cost > self.per_day:
                return int(day[0] + 86400 - now) + 1, \
                    "You have reached today's limit of live model calls. Try again tomorrow, or use the scripted demo."
            if self.per_minute and len(minute) + cost > self.per_minute:
                return int(minute[0] + 60 - now) + 1, "Too many requests in a minute. Slow the pace or wait a moment."
            for _ in range(cost):
                minute.append(now)
                day.append(now)
                self.global_hits.append(now)
            if len(self.hits) > 50_000:  # keep memory bounded
                self.hits = {k: v for k, v in self.hits.items() if v[1] and v[1][-1] > now - 86400}
        return None
