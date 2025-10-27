from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from typing import List, Dict, Any
from .orchestrator import DebateOrchestrator
from .database import get_db
import yaml
import os

app = FastAPI(title="Multi-Agent Debate API", description="Debate orchestration for modular AI agents.")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/agents")
def list_agents():
    # Load agent configs from YAML
    config_path = os.path.join(os.path.dirname(__file__), "../configs/example_agents.yaml")
    with open(config_path, "r") as f:
        agents = yaml.safe_load(f)
    return agents

class DebateRequest(BaseModel):
    question: str
    agents: List[Dict[str, Any]]
    rounds: int = 3

@app.post("/debate")
def debate(request: DebateRequest):
    orchestrator = DebateOrchestrator(request.agents)
    result = orchestrator.run_debate(request.question, request.rounds)
    return JSONResponse(content=result)

@app.post("/batch")
def batch_debate(samples: List[DebateRequest]):
    orchestrator = DebateOrchestrator(samples[0].agents)
    results = [orchestrator.run_debate(s.question, s.rounds) for s in samples]
    # Aggregate accuracy
    accuracy = sum(r["arbiter"]["accuracy"] for r in results) / len(results)
    return {"results": results, "aggregate_accuracy": accuracy}

@app.get("/analytics")
def get_analytics():
    # Placeholder: fetch analytics from DB
    db = get_db()
    return db.get_analytics()

@app.get("/docs", include_in_schema=False)
def custom_swagger_ui_html():
    return app.get_swagger_ui_html(openapi_url=app.openapi_url, title=app.title)
