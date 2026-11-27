import json
import os
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel

from agents.prompting import load_config
from models.base_adapter import PROVIDERS, get_adapter

from .database import get_trial, list_trials, save_trial
from .orchestrator import CourtroomOrchestrator

app = FastAPI(title="Courtroom Simulation API",
              description="Multi-agent courtroom: each role is its own agent backed by its own model.")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

FRONTEND_DIST = os.path.join(os.path.dirname(__file__), "..", "frontend", "dist")


class TrialRequest(BaseModel):
    case_id: Optional[str] = None
    case: Optional[Dict[str, Any]] = None          # a full custom case; overrides case_id
    roles: Dict[str, Dict[str, Any]] = {}          # per-role overrides: persona_id, persona, model, name
    steps: Optional[List[str]] = None              # run only these procedure steps


def _case_for(req: TrialRequest) -> Dict[str, Any]:
    if req.case:
        return req.case
    config = load_config()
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
    return load_config()


@app.get("/api/providers")
def providers():
    out = {}
    for p in PROVIDERS:
        ok, reason = get_adapter({"provider": p}).available()
        out[p] = {"available": ok, "reason": reason}
    return out


@app.post("/api/trial")
def run_trial(req: TrialRequest):
    result = CourtroomOrchestrator(_case_for(req), req.roles).run(req.steps)
    save_trial(result)
    return result


@app.post("/api/trial/stream")
def stream_trial(req: TrialRequest):
    orchestrator = CourtroomOrchestrator(_case_for(req), req.roles)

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
