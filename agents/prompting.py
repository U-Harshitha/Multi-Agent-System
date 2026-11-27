"""Shared prompt templating.

The courtroom configuration (roles, personas, procedure, prompt templates and
sample cases) lives in shared/courtroom.json and is read by both this Python
engine and the browser engine in frontend/src/engine, so both build the same
prompts. Keep the two template implementations in sync:

    {{path.to.value}}         dotted lookup, numeric parts index lists
    {{path|bullets}}          list -> "- a\\n- b"
    {{path|or}}               list -> "a or b"
"""
import copy
import json
import os
import re
from typing import Any, Dict, List

CONFIG_PATH = os.path.join(os.path.dirname(__file__), "..", "shared", "courtroom.json")
_TOKEN = re.compile(r"\{\{\s*([\w.]+)\s*(?:\|\s*(\w+)\s*)?\}\}")


def load_config(path: str = CONFIG_PATH) -> Dict[str, Any]:
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def lookup(ctx: Any, path: str) -> Any:
    cur = ctx
    for part in path.split("."):
        if isinstance(cur, dict):
            cur = cur.get(part)
        elif isinstance(cur, list) and part.isdigit():
            idx = int(part)
            cur = cur[idx] if idx < len(cur) else None
        else:
            return None
        if cur is None:
            return None
    return cur


def _fmt(value: Any, filt: str = None) -> str:
    if value is None:
        return ""
    if isinstance(value, list):
        items = [str(v) for v in value]
        if filt == "bullets":
            return "\n".join(f"- {v}" for v in items)
        if filt == "or":
            return " or ".join(items)
        return ", ".join(items)
    return str(value)


def render(template: str, ctx: Dict[str, Any]) -> str:
    # Two passes so values that themselves contain templates (role titles) resolve.
    out = template
    for _ in range(2):
        out = _TOKEN.sub(lambda m: _fmt(lookup(ctx, m.group(1)), m.group(2)), out)
    return out


def resolve_roles(config: Dict[str, Any], case: Dict[str, Any],
                  overrides: Dict[str, Dict[str, Any]] = None) -> Dict[str, Dict[str, Any]]:
    """Merge role defaults, case-specific people (witnesses) and user overrides."""
    overrides = overrides or {}
    sides = case.get("sides", {"plaintiff": "Plaintiff", "defendant": "Defendant"})
    roles: Dict[str, Dict[str, Any]] = {}
    for rid, base in config["roles"].items():
        role = copy.deepcopy(base)
        person = case.get(role.get("case_person", ""), {}) if role.get("case_person") else {}
        if person:
            role["name"] = person.get("name", rid)
            role["label"] = person.get("label", "THE WITNESS")
            role["title"] = person.get("role", role.get("title", ""))
        ov = overrides.get(rid, {})
        for key in ("name", "label", "model"):
            if ov.get(key):
                role[key] = ov[key]
        persona_id = ov.get("persona_id") or role.get("default_persona")
        presets = config["persona_sets"].get(role.get("persona_set", ""), [])
        preset = next((p for p in presets if p["id"] == persona_id), presets[0] if presets else None)
        role["persona_id"] = preset["id"] if preset else None
        role["persona"] = ov.get("persona") or (preset["text"] if preset else "")
        role["title"] = render(role.get("title", ""), {"sides": sides, "case": case})
        role["id"] = rid
        roles[rid] = role
    return roles


def base_context(config: Dict[str, Any], case: Dict[str, Any], roles: Dict[str, Any]) -> Dict[str, Any]:
    verdicts = case.get("verdicts", ["For the Plaintiff", "For the Defendant"])
    # Deterministic scripted outcome for the offline mock provider.
    seed = sum(ord(c) for c in case.get("id", case.get("title", "")))
    mock_verdict = verdicts[seed % len(verdicts)]
    return {
        "court": config.get("court", {}),
        "case": case,
        "sides": case.get("sides", {}),
        "roles": roles,
        "mock": {"verdict": mock_verdict, "vote": "5 to 1" if seed % 3 else "6 to 0"},
    }


def build_brief(config: Dict[str, Any], role: Dict[str, Any], ctx: Dict[str, Any]) -> str:
    parts = [render(config["brief"][s], ctx) for s in role.get("sees", []) if s in config["brief"]]
    return "\n\n".join(p for p in parts if p.strip())


def format_transcript(turns: List[Dict[str, Any]]) -> str:
    if not turns:
        return "(The record is empty; this is the first statement.)"
    return "\n\n".join(f"{t['label']}: {t['text']}" for t in turns)


def parse_verdict(text: str, options: List[str]) -> str:
    m = re.search(r"VERDICT:\s*(.+)", text or "", re.IGNORECASE)
    if not m:
        return None
    said = m.group(1).strip().strip(".*").lower()
    # Longest option first so "Not Guilty" wins over "Guilty".
    for opt in options:
        if said == opt.lower():
            return opt
    for opt in sorted(options, key=len, reverse=True):
        if opt.lower() in said:
            return opt
    return None
