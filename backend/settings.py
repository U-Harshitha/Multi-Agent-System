"""Deployment settings, all from environment variables.

COURT_BASE_PATH   serve the app under a path prefix, e.g. /courtroom (for the portfolio proxy)
COURT_PROVIDER    provider every role uses by default on this server (e.g. groq, anthropic)
COURT_MODEL_COMPLEX / COURT_MODEL_DEFAULT / COURT_MODEL_QUICK
                  model id for each tier; roles keep their tier from shared/courtroom.json
                  (judge = complex, counsel and jury = default, witnesses and clerk = quick)
COURT_PUBLIC      1 on a public deployment (default: on whenever COURT_BASE_PATH is set): clients cannot pick models or endpoints, batch
                  endpoints and API docs are off, and rate limits apply
COURT_RATE_PER_MIN / COURT_RATE_PER_DAY
                  live model calls allowed per visitor (defaults 45 / 1200 when public, off otherwise)
COURT_DAILY_CAP   live model calls allowed per day across all visitors (default 12000 when public)
COURT_CORS_ORIGINS comma-separated origins allowed to call the API from another site (default *)
COURT_MODEL_TIMEOUT seconds to wait for one model reply (default 40)
"""
import copy
import os
from typing import Any, Dict

from agents.prompting import load_config

BASE_PATH = "/" + os.getenv("COURT_BASE_PATH", "").strip("/") if os.getenv("COURT_BASE_PATH", "").strip("/") else ""

def _flag(name: str) -> bool:
    return os.getenv(name, "").strip().lower() in ("1", "true", "yes", "on")


def _int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, "").strip() or default)
    except ValueError:
        return default


# Fail safe: a deployment under a path prefix (the portfolio's /courtroom) is public
# unless COURT_PUBLIC=0 says otherwise, even if the env var never got synced.
PUBLIC = _flag("COURT_PUBLIC") if os.getenv("COURT_PUBLIC", "").strip() else bool(BASE_PATH)
RATE_PER_MIN = _int("COURT_RATE_PER_MIN", 45 if PUBLIC else 0)
RATE_PER_DAY = _int("COURT_RATE_PER_DAY", 1200 if PUBLIC else 0)
DAILY_CAP = _int("COURT_DAILY_CAP", 12000 if PUBLIC else 0)
CORS_ORIGINS = [o.strip() for o in os.getenv("COURT_CORS_ORIGINS", "*").split(",") if o.strip()]

TIER_DEFAULTS = {
    "groq": {"complex": "openai/gpt-oss-120b", "default": "llama-3.3-70b-versatile", "quick": "llama-3.1-8b-instant"},
    "anthropic": {"complex": "claude-opus-5-5", "default": "claude-sonnet-5-5", "quick": "claude-haiku-5-5"},
    "openai": {"complex": "gpt-4o", "default": "gpt-4o-mini", "quick": "gpt-4o-mini"},
}


def server_config() -> Dict[str, Any]:
    config = load_config()
    provider = os.getenv("COURT_PROVIDER")
    if not provider:
        return dict(config, public=PUBLIC)
    config = copy.deepcopy(config)
    for role in config["roles"].values():
        tier = role["model"].get("tier", "default")
        model = os.getenv(f"COURT_MODEL_{tier.upper()}") or TIER_DEFAULTS.get(provider, {}).get(tier)
        role["model"] = {"provider": provider, "model": model, "tier": tier}
    config["public"] = PUBLIC
    return config
