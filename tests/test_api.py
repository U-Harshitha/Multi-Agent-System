import json
import os
import tempfile
import unittest

os.environ["COURT_DB_PATH"] = os.path.join(tempfile.mkdtemp(), "t.db")

from fastapi.testclient import TestClient  # noqa: E402

from backend.main import app  # noqa: E402

MOCK_ROLES = {r: {"model": {"provider": "mock"}} for r in
              ["clerk", "judge", "plaintiff_counsel", "defense_counsel", "plaintiff_witness", "defense_witness", "jury"]}


class TestAPI(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_config_and_providers(self):
        self.assertIn("india", self.client.get("/api/config").json()["systems"])
        self.assertTrue(self.client.get("/api/providers").json()["mock"]["available"])

    def test_stream_and_store(self):
        resp = self.client.post("/api/trial/stream", json={"case_id": "state-v-okafor", "roles": MOCK_ROLES})
        events = [json.loads(line[6:]) for line in resp.text.splitlines() if line.startswith("data: ")]
        self.assertEqual(events[0]["type"], "start")
        self.assertEqual(events[-1]["type"], "done")
        stored = self.client.get(f"/api/trials/{events[-1]['trial_id']}").json()
        self.assertEqual(stored["verdict"], events[-1]["verdict"])


if __name__ == "__main__":
    unittest.main()


class TestTurnEndpoint(unittest.TestCase):
    def test_single_turn(self):
        client = TestClient(app)
        r = client.post("/api/turn", json={"case_id": "iyer-v-northwind", "step": "p_open", "roles": MOCK_ROLES,
                                           "transcript": [{"label": "THE CLERK", "text": "All rise."}]})
        self.assertEqual(r.status_code, 200)
        self.assertIn("Members of the jury", r.json()["text"])
        r = client.post("/api/turn", json={"case_id": "state-v-shetty", "step": "pw_cross", "micro": "objection_check",
                                           "exam": {"round": 1, "last_question": "Isn't it true?"}, "roles": MOCK_ROLES})
        self.assertTrue(r.json()["text"].startswith("OBJECTION"))

    def test_analyze_without_key(self):
        r = TestClient(app).post("/api/analyze", json={"case_id": "iyer-v-northwind", "transcript": []})
        self.assertIn("error", r.json())

    def test_base_path_mount(self):
        import importlib
        import backend.settings
        import backend.main
        os.environ["COURT_BASE_PATH"] = "/courtroom"
        try:
            importlib.reload(backend.settings)
            mod = importlib.reload(backend.main)
            c = TestClient(mod.server)
            self.assertTrue(c.get("/courtroom/api/health").json()["ok"])
            self.assertEqual(c.get("/", follow_redirects=False).headers["location"], "/courtroom/")
        finally:
            del os.environ["COURT_BASE_PATH"]
            importlib.reload(backend.settings)
            importlib.reload(backend.main)

    def test_server_provider_env(self):
        from backend.settings import server_config
        os.environ["COURT_PROVIDER"] = "groq"
        try:
            roles = server_config()["roles"]
            self.assertEqual(roles["judge"]["model"]["provider"], "groq")
            self.assertEqual(roles["plaintiff_witness"]["model"]["model"], "llama-3.1-8b-instant")
        finally:
            del os.environ["COURT_PROVIDER"]
