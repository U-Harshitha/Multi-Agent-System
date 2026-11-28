"""Deployment settings, all from environment variables.

COURT_BASE_PATH   serve the app under a path prefix, e.g. /courtroom (for the portfolio proxy)
COURT_PROVIDER    provider every role uses by default on this server (e.g. groq, anthropic)
COURT_MODEL_COMPLEX / COURT_MODEL_DEFAULT / COURT_MODEL_QUICK
                  model id for each tier; roles keep their tier from shared/courtroom.json
                  (judge = complex, counsel and jury = default, witnesses and clerk = quick)
"""
import copy
import os
from typing import Any, Dict

from agents.prompting import load_config

BASE_PATH = "/" + os.getenv("COURT_BASE_PATH", "").strip("/") if os.getenv("COURT_BASE_PATH", "").strip("/") else ""

TIER_DEFAULTS = {
    "groq": {"complex": "openai/gpt-oss-120b", "default": "llama-3.3-70b-versatile", "quick": "llama-3.1-8b-instant"},
    "anthropic": {"complex": "claude-opus-5-5", "default": "claude-sonnet-5-5", "quick": "claude-haiku-5-5"},
    "openai": {"complex": "gpt-4o", "default": "gpt-4o-mini", "quick": "gpt-4o-mini"},
}


def server_config() -> Dict[str, Any]:
    config = load_config()
    provider = os.getenv("COURT_PROVIDER")
    if not provider:
        return config
    config = copy.deepcopy(config)
    for role in config["roles"].values():
        tier = role["model"].get("tier", "default")
        model = os.getenv(f"COURT_MODEL_{tier.upper()}") or TIER_DEFAULTS.get(provider, {}).get(tier)
        role["model"] = {"provider": provider, "model": model, "tier": tier}
    return config
