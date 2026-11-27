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
        self.assertEqual(len(self.client.get("/api/config").json()["procedure"]), 17)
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
