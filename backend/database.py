import sqlite3
from typing import Any
import os

def get_db():
    db_path = os.path.join(os.path.dirname(__file__), "../data/state.db")
    conn = sqlite3.connect(db_path)
    return conn

# Example analytics fetch
class DB:
    def __init__(self):
        self.conn = get_db()
    def get_analytics(self):
        # Dummy
        return {"consensus": 0.8, "contradiction": 0.2}
