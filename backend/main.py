import json
import os
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel

from fastapi.responses import RedirectResponse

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
    steps: Optional[List[str]] = None              # run only these procedure steps


class TurnRequest(TrialRequest):
    step: str                                      # procedure step id to speak
    transcript: List[Dict[str, Any]] = []          # turns so far: {label, text, ...}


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
    result = CourtroomOrchestrator(_case_for(req), req.roles, server_config()).run(req.steps)
    save_trial(result)
    return result


@app.post("/api/trial/stream")
def stream_trial(req: TrialRequest):
    orchestrator = CourtroomOrchestrator(_case_for(req), req.roles, server_config())

    def events():
        result: Dict[str, Any] = {}
        for event in orchestrator.run_stream(req.steps):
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
    orchestrator = CourtroomOrchestrator(_case_for(req), req.roles, server_config())
    step = next((s for s in orchestrator.config["procedure"] if s["id"] == req.step), None)
    if not step:
        raise HTTPException(404, f"Unknown step '{req.step}'")
    transcript = [{"label": t.get("label", ""), "text": t.get("text", "")} for t in req.transcript][-40:]
    out = orchestrator.agents[step["speaker"]].speak(step, transcript, orchestrator.ctx)
    role = orchestrator.roles[step["speaker"]]
    return {"text": out["text"], "fallback": out["fallback"], "error": out["error"], "model": role.get("model")}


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
