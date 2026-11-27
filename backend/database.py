"""SQLite store for completed trials.

Saved transcripts are the seed of a training corpus: each one records the case,
which model played which role, and the outcome."""
import json
import os
import sqlite3
import time
from typing import Any, Dict, List, Optional

DB_PATH = os.environ.get("COURT_DB_PATH", os.path.join(os.path.dirname(__file__), "..", "data", "trials.db"))


def get_db() -> sqlite3.Connection:
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.execute(
        """CREATE TABLE IF NOT EXISTS trials (
            id TEXT PRIMARY KEY, created REAL, case_id TEXT, case_title TEXT,
            verdict TEXT, data TEXT)"""
    )
    return conn


def save_trial(result: Dict[str, Any]) -> None:
    with get_db() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO trials VALUES (?, ?, ?, ?, ?, ?)",
            (result["trial_id"], time.time(), result["case"].get("id"), result["case"].get("title"),
             result.get("verdict"), json.dumps(result)),
        )


def list_trials(limit: int = 50) -> List[Dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute(
            "SELECT id, created, case_id, case_title, verdict FROM trials ORDER BY created DESC LIMIT ?", (limit,)
        ).fetchall()
    return [dict(zip(["id", "created", "case_id", "case_title", "verdict"], r)) for r in rows]


def get_trial(trial_id: str) -> Optional[Dict[str, Any]]:
    with get_db() as conn:
        row = conn.execute("SELECT data FROM trials WHERE id = ?", (trial_id,)).fetchone()
    return json.loads(row[0]) if row else None
