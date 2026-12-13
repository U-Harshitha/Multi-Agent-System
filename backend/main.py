import json
import logging
import os
import re
import time
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, StreamingResponse
from pydantic import BaseModel

from agents.prompting import render
from models.base_adapter import PROVIDERS, get_adapter

from . import settings
from .database import get_trial, list_trials, save_trial
from .guard import GuardError, RateLimiter, normalize_case, normalize_overrides, normalize_transcript
from .orchestrator import CourtroomOrchestrator
from .settings import BASE_PATH, server_config

log = logging.getLogger("courtroom")
logging.basicConfig(level=os.getenv("COURT_LOG_LEVEL", "INFO"), format="%(asctime)s %(levelname)s %(name)s %(message)s")

app = FastAPI(title="Courtroom Simulation API",
              description="Multi-agent courtroom and debate: each role is its own agent backed by its own model.",
              docs_url=None if settings.PUBLIC else "/docs", redoc_url=None,
              openapi_url=None if settings.PUBLIC else "/openapi.json")
app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(CORSMiddleware, allow_origins=settings.CORS_ORIGINS, allow_methods=["GET", "POST"],
                   allow_headers=["Content-Type"])

limiter = RateLimiter(settings.RATE_PER_MIN, settings.RATE_PER_DAY, settings.DAILY_CAP)

FRONTEND_DIST = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", "frontend", "dist"))
SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "SAMEORIGIN",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
}


@app.middleware("http")
async def headers(request: Request, call_next):
    response = await call_next(request)
    for k, v in SECURITY_HEADERS.items():
        response.headers.setdefault(k, v)
    if request.url.path.endswith("/api/health") or "/api/" in request.url.path:
        response.headers.setdefault("Cache-Control", "no-store")
    return response


@app.exception_handler(GuardError)
async def guard_error(_request: Request, exc: GuardError):
    return JSONResponse({"detail": str(exc)}, status_code=exc.status)


@app.exception_handler(Exception)
async def unexpected(request: Request, exc: Exception):
    log.exception("unhandled error on %s", request.url.path)
    return JSONResponse({"detail": "Something went wrong on the server. Please try again."}, status_code=500)


class TrialRequest(BaseModel):
    case_id: Optional[str] = None
    case: Optional[Dict[str, Any]] = None          # a full custom case; overrides case_id
    roles: Dict[str, Any] = {}                     # per-role overrides: persona_id, persona, name (model when not public)


class TurnRequest(TrialRequest):
    step: str                                      # procedure step id (speech or examination)
    micro: Optional[str] = None                    # for examinations: question | answer | objection_check | ruling | rephrase
    exam: Dict[str, Any] = {}                      # examination state: round, last_question, objection
    transcript: List[Any] = []                     # turns so far: {label, text, ...}


class AnalyzeRequest(TrialRequest):
    transcript: List[Any] = []


def _client(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for", "")
    return (fwd.split(",")[0].strip() if fwd else "") or (request.client.host if request.client else "unknown")


def _limit(request: Request, cost: int = 1) -> None:
    over = limiter.check(_client(request), cost)
    if over:
        retry, message = over
        raise HTTPException(429, message, headers={"Retry-After": str(retry)})


def _orchestrator(req: TrialRequest) -> CourtroomOrchestrator:
    config = server_config()
    if req.case:
        case = normalize_case(req.case, config)
    else:
        cases = {c["id"]: c for c in config["cases"]}
        case_id = req.case_id or config["cases"][0]["id"]
        if case_id not in cases:
            raise HTTPException(404, f"Unknown case '{case_id}'")
        case = cases[case_id]
    return CourtroomOrchestrator(case, normalize_overrides(req.roles, config, settings.PUBLIC), config)


def _batch_allowed() -> None:
    if settings.PUBLIC:
        raise HTTPException(404, "Not available on the public server")


@app.api_route("/api/health", methods=["GET", "HEAD"])
def health(request: Request, models: int = 0, probe: str = "", catalog: int = 0):
    """Liveness. With ?models=1, also sends one tiny prompt to each configured model and
    reports which answer (and which model actually answered, after any automatic fallback)."""
    config = server_config()
    model = config["roles"]["judge"]["model"]
    ok, _ = get_adapter(model).available()
    out: Dict[str, Any] = {"ok": True, "public": settings.PUBLIC, "provider": model.get("provider"), "models_ready": ok}
    if models:
        seen: Dict[str, Any] = {}
        for rid, role in config["roles"].items():
            m = role["model"]
            key = f"{m.get('provider')}:{m.get('model')}"
            if key not in seen:
                _limit(request)
                adapter = get_adapter(m)
                try:
                    adapter.chat("", [{"role": "user", "content": "Reply with the single word OK."}], max_tokens=8)
                    seen[key] = {"model": m.get("model"), "ok": True, "answered_by": getattr(adapter, "last_model", None) or m.get("model"), "roles": []}
                except Exception as exc:  # noqa: BLE001
                    code = re.match(r"\S+ (\d{3})(?: (\w+))?", str(exc))
                    seen[key] = {"model": m.get("model"), "ok": False, "roles": [],
                                 "error": " ".join(g for g in code.groups() if g) if code else _public_error(str(exc))}
            seen[key]["roles"].append(rid)
        out["models"] = list(seen.values())
    if catalog:
        # The provider's own list of model ids (OpenAI-compatible GET /models).
        _limit(request)
        adapter = get_adapter(model)
        try:
            import requests
            r = requests.get(f"{adapter.base_url}/models", headers={"Authorization": f"Bearer {adapter.api_key}"}, timeout=20)
            out["catalog"] = sorted(m.get("id", "") for m in r.json().get("data", [])) if r.status_code == 200 else f"error {r.status_code}"
        except Exception:  # noqa: BLE001
            out["catalog"] = "unavailable"
    if probe and model.get("provider"):
        # Try other model names on the server's own provider (no endpoints or keys from the client).
        out["probe"] = {}
        for name in [n.strip() for n in probe.split(",") if n.strip()][:8]:
            _limit(request)
            adapter = get_adapter({"provider": model["provider"], "model": name[:100], "fallbacks": []})
            try:
                text = adapter.chat("", [{"role": "user", "content": "Reply with the single word OK."}], max_tokens=8)
                out["probe"][name] = "ok: " + text[:20]
            except Exception as exc:  # noqa: BLE001
                code = re.match(r"\S+ (\d{3})(?: (\w+))?", str(exc))
                out["probe"][name] = " ".join(g for g in code.groups() if g) if code else _public_error(str(exc))
    return out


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
    _batch_allowed()
    result = _orchestrator(req).run()
    save_trial(result)
    return result


@app.post("/api/trial/stream")
def stream_trial(req: TrialRequest):
    _batch_allowed()
    orchestrator = _orchestrator(req)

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


MICROS = ("question", "rephrase", "answer", "objection_check", "ruling")


@app.post("/api/turn")
def one_turn(req: TurnRequest, request: Request):
    """Generate a single turn. The browser drives the trial one short request at a
    time, which survives proxies and serverless timeouts better than one long stream."""
    orch = _orchestrator(req)
    step = next((s for s in orch.procedure if s["id"] == req.step), None)
    if not step:
        raise HTTPException(404, f"Unknown step '{req.step}'")
    if step.get("type") == "exam":
        speakers = {"question": step["examiner"], "rephrase": step["examiner"], "answer": step["witness"],
                    "objection_check": step["opponent"], "ruling": "judge"}
        if req.micro not in speakers:
            raise HTTPException(400, "Examination steps need micro: " + ", ".join(speakers))
        speaker = speakers[req.micro]
    else:
        speaker = step["speaker"]
    if orch.roles[speaker].get("model", {}).get("provider") != "mock":
        _limit(request)
    # Each turn gets only the context it needs: free-tier providers limit tokens per minute,
    # and resending the whole record on every question is what exhausts them.
    window = {"objection_check": 4, "ruling": 6, "rephrase": 8, "question": 14, "answer": 10}.get(req.micro or "", 60)
    transcript = normalize_transcript(req.transcript, window)
    started = time.time()
    if step.get("type") == "exam":
        exam = req.exam if isinstance(req.exam, dict) else {}
        try:
            rnd = max(1, min(int(exam.get("round", 1)), 10))
        except (TypeError, ValueError):
            rnd = 1
        state = {"round": rnd, "last_question": str(exam.get("last_question", ""))[:600],
                 "objection": str(exam.get("objection", ""))[:400]}
        out = orch.micro(step, req.micro, state, speaker, transcript)
    else:
        out = orch.turn(speaker, dict(step, phase=render(step["phase"], orch.ctx)), transcript)
    model = dict(orch.roles[speaker].get("model") or {})
    used = getattr(orch.agents[speaker].adapter, "last_model", None)
    if used and not out["fallback"]:
        model["model"] = used  # the model that actually answered (after any automatic fallback)
    log.info("turn case=%s step=%s micro=%s speaker=%s provider=%s fallback=%s ms=%d",
             orch.case.get("id"), req.step, req.micro or "-", speaker, model.get("provider"), out["fallback"],
             (time.time() - started) * 1000)
    if out["error"]:
        log.warning("model error for %s: %s", speaker, out["error"][:300])
    return {"text": out["text"], "fallback": out["fallback"],
            "error": _public_error(out["error"]) if settings.PUBLIC else out["error"],
            "model": {k: model.get(k) for k in ("provider", "model", "tier")}}


def _public_error(error: Optional[str]) -> Optional[str]:
    """Provider errors can echo request details; visitors get a short reason only."""
    if not error:
        return None
    if "429" in error or "rate" in error.lower():
        return "the model is busy (rate limited)"
    if "model_not_found" in error or "decommission" in error.lower():
        return "the configured model has been retired by the provider"
    if "declined" in error:
        return "the model declined to answer"
    if "not set" in error:
        return "no model key is configured on the server"
    if "timed out" in error.lower() or "timeout" in error.lower():
        return "the model took too long to reply"
    return "the model could not be reached"


ANALYST_PROMPT = """You are a neutral, experienced {expert} reviewing a simulated {kind} ({system}).
{subject}: {title}. Possible outcomes: {verdicts}. Side A is the {a}; side B is the {b}.

TRANSCRIPT:
{transcript}

Reply with only a JSON object of this shape:
{{"plaintiff_best": ["...", "..."], "defense_best": ["...", "..."], "turning_point": "...",
  "missed_opportunity": "...", "stronger_side": "plaintiff" | "defendant", "confidence": 0-100}}
"plaintiff_best" is about side A and "defense_best" about side B; "stronger_side" is "plaintiff" for side A.
Each string is one short sentence. Base everything only on the transcript."""


@app.post("/api/analyze")
def analyze(req: AnalyzeRequest, request: Request):
    """A consultant's read of a finished trial or debate, using the judge's model on this server."""
    orch = _orchestrator(req)
    debate = orch.system.get("mode") == "debate"
    turns = normalize_transcript(req.transcript, 80)
    transcript = "\n\n".join(f"{t['label']}: {t['text']}" for t in turns)
    prompt = ANALYST_PROMPT.format(
        expert="debate coach" if debate else "trial consultant", kind="debate" if debate else "trial",
        subject="Motion" if debate else "Case", system=orch.system["label"], title=orch.case.get("title", ""),
        verdicts=" or ".join(orch.case.get("verdicts", [])), a=orch.case["sides"]["plaintiff"],
        b=orch.case["sides"]["defendant"], transcript=transcript[:60000])
    agent = orch.agents["judge"]
    ok, reason = agent.adapter.available()
    if not ok:
        return {"error": _public_error(reason) if settings.PUBLIC else reason}
    _limit(request, cost=3)
    try:
        text = agent.respond("", prompt, max_tokens=700)
        m = re.search(r"\{.*\}", text, re.S)
        return json.loads(m.group(0)) if m else {"error": "The model did not return an analysis. Try again."}
    except Exception as exc:  # noqa: BLE001 - surface any provider error to the UI
        log.warning("analysis failed: %s", str(exc)[:300])
        return {"error": "The analysis failed: " + (_public_error(str(exc)) if settings.PUBLIC else str(exc)[:300])}


@app.get("/api/trials")
def trials():
    _batch_allowed()
    return list_trials()


@app.get("/api/trials/{trial_id}")
def trial(trial_id: str):
    _batch_allowed()
    data = get_trial(trial_id)
    if not data:
        raise HTTPException(404, "Trial not found")
    return data


@app.api_route("/api/{rest:path}", methods=["GET", "POST"], include_in_schema=False)
def api_not_found(rest: str):
    raise HTTPException(404, "Unknown API endpoint")


@app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
def frontend(path: str):
    """Serve the built UI (frontend/dist) when present."""
    target = os.path.normpath(os.path.join(FRONTEND_DIST, path))
    if path and target.startswith(FRONTEND_DIST + os.sep) and os.path.isfile(target):
        # Vite fingerprints everything under assets/, so it can be cached for good.
        cache = "public, max-age=31536000, immutable" if "/assets/" in target.replace(os.sep, "/") else "public, max-age=3600"
        return FileResponse(target, headers={"Cache-Control": cache})
    index = os.path.join(FRONTEND_DIST, "index.html")
    if os.path.isfile(index):
        return FileResponse(index, headers={"Cache-Control": "no-cache"})
    return JSONResponse({"message": "UI not built. Run `npm install && npm run build` in frontend/, or use `npm run dev`."})


# `server` is what uvicorn runs. With COURT_BASE_PATH=/courtroom the whole app
# (UI and API) lives under /courtroom, matching the portfolio's Vercel rewrite.
if BASE_PATH:
    server = FastAPI(title="Courtroom (mounted)", docs_url=None, redoc_url=None, openapi_url=None)
    server.mount(BASE_PATH, app)

    @server.get("/", include_in_schema=False)
    def _root():
        return RedirectResponse(BASE_PATH + "/")

    @server.get("/healthz", include_in_schema=False)
    def _healthz():
        return {"ok": True}
else:
    server = app
