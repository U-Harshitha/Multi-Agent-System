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
            self.assertEqual(roles["plaintiff_witness"]["model"]["model"], "openai/gpt-oss-20b")
            self.assertEqual(roles["plaintiff_counsel"]["model"]["fallbacks"], ["openai/gpt-oss-20b", "openai/gpt-oss-120b"])
        finally:
            del os.environ["COURT_PROVIDER"]


class TestProductionGuards(unittest.TestCase):
    """Public deployment: no client-chosen models, validated input, rate limits."""

    def setUp(self):
        from backend import main, settings
        self.main, self.settings = main, settings
        self._public, self._limiter = settings.PUBLIC, main.limiter
        settings.PUBLIC = True
        self.client = TestClient(app)

    def tearDown(self):
        self.settings.PUBLIC = self._public
        self.main.limiter = self._limiter

    def test_client_cannot_choose_model_or_endpoint(self):
        from backend.guard import normalize_overrides
        cfg = self.client.get("/api/config").json()
        self.assertTrue(cfg["public"])
        evil = {"judge": {"model": {"provider": "openai_compat", "base_url": "http://169.254.169.254/v1"},
                          "persona": "x" * 5000, "persona_id": "brisk"}, "nobody": {"name": "x"}}
        clean = normalize_overrides(evil, cfg, public=True)
        self.assertEqual(set(clean), {"judge"})
        self.assertNotIn("model", clean["judge"])
        self.assertEqual(len(clean["judge"]["persona"]), 800)
        self.assertIn("model", normalize_overrides(evil, cfg, public=False)["judge"])

    def test_batch_endpoints_off(self):
        self.assertEqual(self.client.post("/api/trial", json={}).status_code, 404)
        self.assertEqual(self.client.get("/api/trials").status_code, 404)
        self.assertEqual(self.client.get("/api/nope").status_code, 404)

    def test_bad_custom_case_is_normalised(self):
        r = self.client.post("/api/turn", json={"case": {"system": "debate", "title": 5, "verdicts": []},
                                                "roles": MOCK_ROLES, "step": "p_open"})
        self.assertEqual(r.status_code, 200, r.text)
        r = self.client.post("/api/turn", json={"case": "nonsense", "step": "p_open"})
        self.assertEqual(r.status_code, 422)
        r = self.client.post("/api/turn", json={"case": {"summary": "x" * 50000}, "step": "p_open"})
        self.assertEqual(r.status_code, 413)
        r = self.client.post("/api/turn", json={"case_id": "iyer-v-northwind", "step": "pw_direct", "micro": "answer",
                                                "exam": {"round": "abc"}, "transcript": [1, None, {"label": 3}]})
        self.assertEqual(r.status_code, 200, r.text)

    def test_rate_limit(self):
        from backend.guard import RateLimiter
        self.main.limiter = RateLimiter(per_minute=2, per_day=0, global_day=0)
        body = {"case_id": "iyer-v-northwind", "step": "call"}  # real (keyless) provider: counts
        codes = [self.client.post("/api/turn", json=body, headers={"x-forwarded-for": "9.9.9.9"}).status_code
                 for _ in range(3)]
        self.assertEqual(codes, [200, 200, 429])
        other = self.client.post("/api/turn", json=body, headers={"x-forwarded-for": "8.8.8.8"})
        self.assertEqual(other.status_code, 200)
        r = self.client.post("/api/turn", json=body, headers={"x-forwarded-for": "9.9.9.9"})
        self.assertIn("Retry-After", r.headers)

    def test_global_cap(self):
        from backend.guard import RateLimiter
        lim = RateLimiter(0, 0, 3)
        self.assertIsNone(lim.check("a", now=0))
        self.assertIsNone(lim.check("b", cost=2, now=1))
        self.assertIsNotNone(lim.check("c", now=2))
        self.assertIsNone(lim.check("c", now=86401))  # the day rolls over

    def test_errors_are_short_and_headers_set(self):
        r = self.client.post("/api/turn", json={"case_id": "iyer-v-northwind", "step": "call"})
        self.assertTrue(r.json()["fallback"])
        self.assertEqual(r.json()["error"], "no model key is configured on the server")
        self.assertEqual(r.headers["x-content-type-options"], "nosniff")
        self.assertEqual(r.headers["cache-control"], "no-store")

    def test_debate_analysis_prompt(self):
        r = self.client.post("/api/analyze", json={"case_id": "motion-phones", "transcript": []})
        self.assertIn("error", r.json())


class TestModelFallback(unittest.TestCase):
    """A retired model is skipped automatically and the next model answers."""

    def test_retired_model_falls_back(self):
        from unittest import mock
        from models import openai_adapter
        from models.openai_adapter import GroqAdapter

        calls = []

        class Resp:
            def __init__(self, status, payload):
                self.status_code, self._p = status, payload
                self.text = json.dumps(payload)
                self.headers = {}

            def json(self):
                return self._p

        def fake_post(url, headers, json=None, timeout=None):
            calls.append(json["model"])
            if json["model"] == "llama-old":
                return Resp(400, {"error": {"message": "The model `llama-old` has been decommissioned", "code": "model_decommissioned"}})
            return Resp(200, {"choices": [{"message": {"content": "Hello."}}]})

        openai_adapter._DEAD.clear()
        a = GroqAdapter("llama-old", api_key="x", fallbacks=["openai/gpt-oss-20b"])
        with mock.patch("requests.post", fake_post):
            self.assertEqual(a.chat("", [{"role": "user", "content": "hi"}]), "Hello.")
            self.assertEqual(a.last_model, "openai/gpt-oss-20b")
            self.assertEqual(a.chat("", [{"role": "user", "content": "hi"}]), "Hello.")
        self.assertEqual(calls, ["llama-old", "openai/gpt-oss-20b", "openai/gpt-oss-20b"])  # retired model not retried
        openai_adapter._DEAD.clear()

    def test_other_errors_do_not_fall_back(self):
        from unittest import mock
        from models import openai_adapter
        from models.base_adapter import AdapterError
        from models.openai_adapter import GroqAdapter

        class Resp:
            status_code, text, headers = 401, '{"error": {"message": "Invalid API Key", "code": "invalid_api_key"}}', {}

            def json(self):
                return json.loads(self.text)

        openai_adapter._DEAD.clear()
        with mock.patch("requests.post", lambda *a, **k: Resp()):
            with self.assertRaises(AdapterError):
                GroqAdapter("m", api_key="x").chat("", [{"role": "user", "content": "hi"}])
        self.assertEqual(openai_adapter._DEAD, {})

    def test_health_model_check(self):
        r = TestClient(app).get("/api/health?models=1")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.json()["models"])


class TestModelRotation(unittest.TestCase):
    def _run(self, replies):
        from unittest import mock
        from models import openai_adapter
        from models.openai_adapter import GroqAdapter
        calls = []

        class Resp:
            def __init__(self, status, payload):
                self.status_code, self._p, self.text, self.headers = status, payload, json.dumps(payload), {}

            def json(self):
                return self._p

        def fake_post(url, headers, json=None, timeout=None):
            calls.append(json["model"])
            status, content = replies[json["model"]]
            return Resp(status, {"choices": [{"message": {"content": content}}]} if status == 200 else {"error": {"code": "rate_limit_exceeded"}})

        openai_adapter._DEAD.clear()
        a = GroqAdapter("a", api_key="x", fallbacks=["b", "c"])
        with mock.patch("requests.post", fake_post), mock.patch("time.sleep"):
            try:
                return a.chat("", [{"role": "user", "content": "hi"}]), a.last_model, calls
            except Exception as exc:  # noqa: BLE001
                return str(exc), None, calls

    def test_rate_limited_model_hands_over(self):
        text, used, calls = self._run({"a": (429, ""), "b": (200, "Objection, Your Honor."), "c": (200, "x")})
        self.assertEqual((text, used, calls), ("Objection, Your Honor.", "b", ["a", "b"]))

    def test_refusal_hands_over(self):
        text, used, _ = self._run({"a": (200, "I'm sorry, but I can't comply with that."), "b": (200, "Thank you, Chair."), "c": (200, "x")})
        self.assertEqual((text, used), ("Thank you, Chair.", "b"))

    def test_all_busy(self):
        text, used, calls = self._run({"a": (429, ""), "b": (429, ""), "c": (429, "")})
        self.assertIn("429", text)
        self.assertEqual(calls, ["a", "b", "c", "c"])  # only the last model waits and retries
