"""Shared prompt templating, legal grounding and citation checks.

shared/courtroom.json (roles, personas, legal systems, procedures, prompt templates,
sample cases) and shared/law.json (curated authorities) are read by both this Python
engine and the browser engine in frontend/src/engine. Keep the two implementations
in sync:

    {{path.to.value}}         dotted lookup, numeric parts index lists
    {{path|bullets}}          list -> "- a\\n- b"
    {{path|or}}               list -> "a or b"
"""
import copy
import json
import os
import re
from typing import Any, Dict, List, Optional

SHARED = os.path.join(os.path.dirname(__file__), "..", "shared")
CONFIG_PATH = os.path.join(SHARED, "courtroom.json")
LAW_PATH = os.path.join(SHARED, "law.json")
_TOKEN = re.compile(r"\{\{\s*([\w.]+)\s*(?:\|\s*(\w+)\s*)?\}\}")


_FILES: Dict[str, Any] = {}


def _load_json(path: str) -> Any:
    """Parsed JSON, cached until the file changes. Callers get their own copy."""
    mtime = os.path.getmtime(path)
    hit = _FILES.get(path)
    if not hit or hit[0] != mtime:
        with open(path, "r", encoding="utf-8") as f:
            hit = _FILES[path] = (mtime, json.load(f))
    return copy.deepcopy(hit[1])


def load_config(path: str = CONFIG_PATH) -> Dict[str, Any]:
    return _load_json(path)


def load_law(path: str = LAW_PATH) -> List[Dict[str, Any]]:
    return _load_json(path)["authorities"]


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
    out = template or ""
    for _ in range(2):  # two passes so values that contain templates resolve
        out = _TOKEN.sub(lambda m: _fmt(lookup(ctx, m.group(1)), m.group(2)), out)
    return out


# ---------------------------------------------------------------- systems & roles

def system_of(config: Dict[str, Any], case: Dict[str, Any]) -> Dict[str, Any]:
    sid = case.get("system", "us")
    return dict(config["systems"].get(sid, config["systems"]["us"]), id=sid)


def resolve_roles(config: Dict[str, Any], case: Dict[str, Any],
                  overrides: Dict[str, Dict[str, Any]] = None) -> Dict[str, Dict[str, Any]]:
    """Merge role defaults, the legal system's roles, case people (witnesses) and user overrides."""
    overrides = overrides or {}
    system = system_of(config, case)
    sides = case.get("sides", {"plaintiff": "Plaintiff", "defendant": "Defendant"})
    roles: Dict[str, Dict[str, Any]] = {}
    for rid, base in config["roles"].items():
        role = copy.deepcopy(base)
        for k, v in system.get("roles", {}).get(rid, {}).items():
            role[k] = copy.deepcopy(v)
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


# ---------------------------------------------------------------- grounding

def authorities_for(case: Dict[str, Any], law: List[Dict[str, Any]], limit: int = 8) -> List[Dict[str, Any]]:
    """The case's curated authorities, or keyword retrieval for a custom case."""
    sid = case.get("system", "us")
    pool = [a for a in law if a["system"] == sid]
    if case.get("authorities"):
        ids = case["authorities"]
        return [a for i in ids for a in pool if a["id"] == i]
    text = " ".join(str(case.get(k, "")) for k in ("kind", "summary", "plaintiff_theory", "defense_theory")).lower()
    words = set(re.findall(r"[a-z]{4,}", text))
    criminal = "criminal" in text or case.get("verdicts", [""])[0].lower().startswith(("guilty", "accused"))

    def score(a):
        s = sum(2 for t in a["tags"] if t in text) + len(words & set(re.findall(r"[a-z]{4,}", a["text"].lower()))) * 0.2
        if "standard" in a["tags"]:
            s += 5 if (("criminal" in a["tags"]) == criminal) else -5
        if "evidence" in a["tags"]:
            s += 1.5
        return s

    return sorted(pool, key=score, reverse=True)[:limit]


_CITE_PATTERNS = [
    (re.compile(r"(?:(?<!\.)\bss?\.|\bsections?|§+)\s*(\d+[A-Z]?)(?:\s*(?:-|–|,|and|to)\s*(\d+[A-Z]?))?", re.I), "s"),
    (re.compile(r"\b(?:rules?|R\.\s*Evid\.|FRE)\s*(\d+)(?:\([a-z0-9]+\))?(?:\s*(?:,|and|-)\s*(\d+))?", re.I), "r"),
    (re.compile(r"\barticle\s+(\d+[A-Z]?)", re.I), "a"),
]
_PRECEDENT = re.compile(r"\b\d+\s+U\.\s?S\.\s+\d+|\bAIR\s+\d{4}\s+SC\s+\d+|\(\d{4}\)\s*\d+\s+SCC\s+\d+|\b\d{4}\s+SCC\s+OnLine\s+\w+\s+\d+", re.I)


def citation_keys(text: str) -> Dict[str, str]:
    """Map normalised citation keys (e.g. 's:303', 'r:611', 'p:397 u.s. 358') to the text that cited them."""
    keys: Dict[str, str] = {}
    for pat, kind in _CITE_PATTERNS:
        for m in pat.finditer(text or ""):
            for g in m.groups():
                if g:
                    keys[f"{kind}:{g.upper()}"] = m.group(0).strip()
    for m in _PRECEDENT.finditer(text or ""):
        keys["p:" + re.sub(r"\s+", " ", m.group(0).lower())] = m.group(0).strip()
    return keys


def check_citations(text: str, law: List[Dict[str, Any]], system_id: str) -> List[Dict[str, Any]]:
    """Flag citations not found in the authorities on file. Systems with no
    authorities (debate) are not checked."""
    allowed = {}
    for a in law:
        if a["system"] == system_id:
            allowed.update(citation_keys(a["cite"]))
    if not allowed:
        return []
    return [{"key": k, "text": t, "verified": k in allowed} for k, t in citation_keys(text).items()]


# ---------------------------------------------------------------- context & prompts

def base_context(config: Dict[str, Any], case: Dict[str, Any], roles: Dict[str, Any],
                 law: Optional[List[Dict[str, Any]]] = None) -> Dict[str, Any]:
    law = law if law is not None else load_law()
    verdicts = case.get("verdicts", ["For the Plaintiff", "For the Defendant"])
    # Deterministic scripted outcome for the offline mock provider; counsel styles shift it
    # so the strategy lab shows different outcomes even offline.
    seed = sum(ord(c) for c in case.get("id", case.get("title", "")))
    seed += sum(ord(c) for rid in ("plaintiff_counsel", "defense_counsel") for c in (roles[rid].get("persona_id") or ""))
    auths = authorities_for(case, law)
    votes = system_of(config, case).get("mock_votes", ["5 to 1", "6 to 0"])
    return {
        "system": system_of(config, case),
        "case": case,
        "sides": case.get("sides", {}),
        "roles": roles,
        "authorities": [f"{a['cite']}: {a['text']}" for a in auths],
        "authority_cites": [a["cite"] for a in auths],
        "mock": {"verdict": verdicts[seed % len(verdicts)],
                 "vote": votes[0] if seed % 3 else votes[-1]},
    }


def format_transcript(turns: List[Dict[str, Any]]) -> str:
    if not turns:
        return "(The record is empty; this is the first statement.)"
    return "\n\n".join(f"{t['label']}: {t['text']}" for t in turns)


def build_prompts(config: Dict[str, Any], role: Dict[str, Any], tpl: Dict[str, Any],
                  transcript: List[Dict[str, Any]], ctx: Dict[str, Any], extra: Dict[str, Any] = None,
                  mock: str = None) -> Dict[str, str]:
    local = dict(ctx, role=role, persona=role.get("persona", ""), **(extra or {}))
    sysdef = ctx.get("system") or {}
    brief = dict(config["brief"], **sysdef.get("brief", {}))
    prompts = dict(config["prompts"], **sysdef.get("prompts", {}))
    parts = [render(brief[s], local) for s in role.get("sees", [])
             if s in brief and not (s == "authorities" and not ctx.get("authorities"))]
    local["brief"] = "\n\n".join(p for p in parts if p.strip())
    system = render(prompts["system"], local)
    local.update(step=tpl, instruction=render(tpl["instruction"], local), transcript=format_transcript(transcript))
    user = render(prompts["turn"], local)
    return {"system": system, "user": user, "mock": render(mock if mock is not None else tpl.get("mock", ""), local)}


def micro_template(config: Dict[str, Any], system: Dict[str, Any], name: str) -> Dict[str, Any]:
    """An examination micro-step template, with the legal system's (or debate's) overrides."""
    return dict(config["micro"][name], **system.get("micro", {}).get(name, {}))


def exam_extra(config: Dict[str, Any], step: Dict[str, Any], roles: Dict[str, Any], state: Dict[str, Any]) -> Dict[str, Any]:
    kind = config["exam_kinds"][step["kind"]]
    return {
        "exam": {"label": kind["label"], "style": kind["style"], "max_rounds": step["max_rounds"],
                 "round": state.get("round", 1), "last_question": state.get("last_question", ""),
                 "objection": state.get("objection", "")},
        "examiner": roles[step["examiner"]], "witness": roles[step["witness"]], "opponent": roles[step["opponent"]],
    }


def exam_mock(step: Dict[str, Any], micro: str, rnd: int) -> str:
    m = step.get("mock", {})
    obj = m.get("objection") or {}
    if micro == "question":
        qs = m.get("questions", [])
        return qs[rnd - 1] if rnd <= len(qs) else "No further questions, {{system.address}}."
    if micro == "answer":
        ans = m.get("answers", [])
        return ans[rnd - 1] if rnd <= len(ans) else "Yes."
    if micro == "objection_check":
        return obj["text"] if obj.get("round") == rnd else "NO OBJECTION"
    if micro == "ruling":
        return obj.get("ruling", "Overruled.")
    if micro == "rephrase":
        return obj.get("rephrase", "I'll rephrase the question.")
    return ""


# ---------------------------------------------------------------- parsing

def parse_verdict(text: str, options: List[str]) -> Optional[str]:
    m = re.search(r"VERDICT:\s*(.+)", text or "", re.IGNORECASE)
    if not m:
        return None
    said = m.group(1).strip().strip(".*").lower()
    for opt in options:
        if said == opt.lower():
            return opt
    for opt in sorted(options, key=len, reverse=True):
        if opt.lower() in said:
            return opt
    return None


def parse_objection(text: str, address: str) -> Optional[str]:
    m = re.match(r"\W*OBJECTION\b\s*:?\s*(.*)", (text or "").strip(), re.IGNORECASE | re.DOTALL)
    if not m:
        return None
    body = m.group(1).strip().split("\n")[0].strip()
    ground, _, reason = body.partition(" - ")
    ground = ground.strip().rstrip(".") or "Improper question"
    out = f"Objection, {address}. {ground[0].upper() + ground[1:]}."
    reason = reason.strip()
    return out + (f" {reason[0].upper() + reason[1:]}" if reason else "")


def is_sustained(text: str) -> bool:
    t = (text or "").lower()
    s, o = t.find("sustain"), t.find("overrul")
    return s != -1 and (o == -1 or s < o)


def ends_exam(text: str) -> bool:
    return bool(re.search(r"no further questions", text or "", re.IGNORECASE))
