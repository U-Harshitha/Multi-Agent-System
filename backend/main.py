import json
import os
import re
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel

from fastapi.responses import RedirectResponse

from agents.prompting import render
from models.base_adapter import PROVIDERS, get_adapter

from .database import get_trial, list_trials, save_trial
from .orchestrator import CourtroomOrchestrator
from .settings import BASE_PATH, server_config

app = FastAPI(title="Courtroom Simulation API",
              description="Multi-agent courtroom: each role is its own agent backed by its own model.")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

FRONTEND_DIST = os.path.join(os.path.dirname(__file__), "..", "frontend", "dist")


class TrialRequest(BaseModel):
    case_id: Optional[str] = None
    case: Optional[Dict[str, Any]] = None          # a full custom case; overrides case_id
    roles: Dict[str, Dict[str, Any]] = {}          # per-role overrides: persona_id, persona, model, name


class TurnRequest(TrialRequest):
    step: str                                      # procedure step id (speech or examination)
    micro: Optional[str] = None                    # for examinations: question | answer | objection_check | ruling | rephrase
    exam: Dict[str, Any] = {}                      # examination state: round, last_question, objection
    transcript: List[Dict[str, Any]] = []          # turns so far: {label, text, ...}


class AnalyzeRequest(TrialRequest):
    transcript: List[Dict[str, Any]] = []


def _case_for(req: TrialRequest) -> Dict[str, Any]:
    if req.case:
        return req.case
    config = server_config()
    cases = {c["id"]: c for c in config["cases"]}
    case_id = req.case_id or config["cases"][0]["id"]
    if case_id not in cases:
        raise HTTPException(404, f"Unknown case '{case_id}'")
    return cases[case_id]


@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/config")
def config():
    return server_config()


@app.get("/api/providers")
def providers():
    out = {}
    for p in PROVIDERS:
        ok, reason = get_adapter({"provider": p}).available()
        out[p] = {"available": ok, "reason": reason}
    return out


@app.post("/api/trial")
def run_trial(req: TrialRequest):
    result = CourtroomOrchestrator(_case_for(req), req.roles, server_config()).run()
    save_trial(result)
    return result


@app.post("/api/trial/stream")
def stream_trial(req: TrialRequest):
    orchestrator = CourtroomOrchestrator(_case_for(req), req.roles, server_config())

    def events():
        result: Dict[str, Any] = {}
        for event in orchestrator.run_stream():
            if event["type"] == "start":
                result.update(trial_id=event["trial_id"], case=event["case"], roles=event["roles"])
            if event["type"] == "done":
                result.update(verdict=event["verdict"], metrics=event["metrics"], transcript=event["transcript"])
                save_trial(result)
            yield f"data: {json.dumps(event)}\n\n"

    return StreamingResponse(events(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.post("/api/turn")
def one_turn(req: TurnRequest):
    """Generate a single turn. The browser drives the trial one short request at a
    time, which survives proxies and serverless timeouts better than one long stream."""
    orch = CourtroomOrchestrator(_case_for(req), req.roles, server_config())
    step = next((s for s in orch.procedure if s["id"] == req.step), None)
    if not step:
        raise HTTPException(404, f"Unknown step '{req.step}'")
    transcript = [{"label": t.get("label", ""), "text": t.get("text", "")} for t in req.transcript][-60:]
    if step.get("type") == "exam":
        speakers = {"question": step["examiner"], "rephrase": step["examiner"], "answer": step["witness"],
                    "objection_check": step["opponent"], "ruling": "judge"}
        if req.micro not in speakers:
            raise HTTPException(400, "Examination steps need micro: " + ", ".join(speakers))
        speaker = speakers[req.micro]
        state = {"round": int(req.exam.get("round", 1)), "last_question": str(req.exam.get("last_question", ""))[:600],
                 "objection": str(req.exam.get("objection", ""))[:400]}
        out = orch.micro(step, req.micro, state, speaker, transcript)
    else:
        speaker = step["speaker"]
        out = orch.turn(speaker, dict(step, phase=render(step["phase"], orch.ctx)), transcript)
    return {"text": out["text"], "fallback": out["fallback"], "error": out["error"],
            "model": orch.roles[speaker].get("model")}


ANALYST_PROMPT = """You are a neutral, experienced trial consultant reviewing a simulated trial ({system}).
Case: {title}. Possible outcomes: {verdicts}.

TRANSCRIPT:
{transcript}

Reply with only a JSON object of this shape:
{{"plaintiff_best": ["...", "..."], "defense_best": ["...", "..."], "turning_point": "...",
  "missed_opportunity": "...", "stronger_side": "plaintiff" | "defendant", "confidence": 0-100}}
Each string is one short sentence. Base everything only on the transcript."""


@app.post("/api/analyze")
def analyze(req: AnalyzeRequest):
    """A consultant's read of a finished trial, using the judge's model on this server."""
    orch = CourtroomOrchestrator(_case_for(req), req.roles, server_config())
    transcript = "\n\n".join(f"{t.get('label', '')}: {t.get('text', '')}" for t in req.transcript[-80:])
    prompt = ANALYST_PROMPT.format(system=orch.system["label"], title=orch.case.get("title", ""),
                                   verdicts=" or ".join(orch.case.get("verdicts", [])), transcript=transcript[:60000])
    agent = orch.agents["judge"]
    ok, reason = agent.adapter.available()
    if not ok:
        return {"error": reason}
    try:
        text = agent.respond("", prompt, max_tokens=700)
        m = re.search(r"\{.*\}", text, re.S)
        return json.loads(m.group(0)) if m else {"error": "The model did not return an analysis."}
    except Exception as exc:  # noqa: BLE001 - surface any provider error to the UI
        return {"error": str(exc)[:300]}


@app.get("/api/trials")
def trials():
    return list_trials()


@app.get("/api/trials/{trial_id}")
def trial(trial_id: str):
    data = get_trial(trial_id)
    if not data:
        raise HTTPException(404, "Trial not found")
    return data


@app.get("/{path:path}", include_in_schema=False)
def frontend(path: str):
    """Serve the built UI (frontend/dist) when present."""
    target = os.path.normpath(os.path.join(FRONTEND_DIST, path))
    if path and target.startswith(os.path.normpath(FRONTEND_DIST)) and os.path.isfile(target):
        return FileResponse(target)
    index = os.path.join(FRONTEND_DIST, "index.html")
    if os.path.isfile(index):
        return FileResponse(index)
    return {"message": "UI not built. Run `npm install && npm run build` in frontend/, or use `npm run dev`."}


# `server` is what uvicorn runs. With COURT_BASE_PATH=/courtroom the whole app
# (UI and API) lives under /courtroom, matching the portfolio's Vercel rewrite.
if BASE_PATH:
    server = FastAPI(title="Courtroom (mounted)", docs_url=None, redoc_url=None, openapi_url=None)
    server.mount(BASE_PATH, app)

    @server.get("/", include_in_schema=False)
    def _root():
        return RedirectResponse(BASE_PATH + "/")
else:
    server = app
