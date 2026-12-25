import hashlib
from http.client import HTTPConnection
import json
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

from risknav import quality
from risknav.service import APIError, PlanningApp, create_server, validate_request


class PlanningServiceTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="risknav-service-")
        self.root = Path(self.tmp.name)
        self.app = PlanningApp(data_root=self.root / "sessions", study_path=self.root / "viewer.json")

    def tearDown(self):
        self.tmp.cleanup()

    def test_new_seed_uses_existing_episode_and_repeats_frames(self):
        request = dict(seed=8675309, controller="goal", mode="baseline")
        with patch.object(quality, "episode", wraps=quality.episode) as episode:
            first = self.app.simulate(request)
            self.assertTrue(episode.call_args.kwargs["capture"])
        second = self.app.simulate(request)
        one, two = first["runs"][0], second["runs"][0]
        self.assertEqual(one["replay"], two["replay"])
        self.assertNotEqual(first["id"], second["id"])
        self.assertGreater(len(one["replay"]["frames"]), 2)
        self.assertEqual(one["metrics"]["eval_seed"], 8675309)
        frames = one["replay"]["frames"]
        self.assertEqual(len(frames), one["metrics"]["steps"] + 1)
        dynamic = lambda frame: [(o["x"], o["y"]) for o in frame["obstacles"] if o["kind"].startswith("dynamic")]
        self.assertNotEqual(dynamic(frames[0]), dynamic(frames[-1]))
        self.assertIn("net_clearance", frames[1])
        self.assertEqual(frames[-1]["state"], one["metrics"]["reason"])
        metrics = dict(one["metrics"])
        metrics.pop("controller_seconds")
        repeated = dict(two["metrics"])
        repeated.pop("controller_seconds")
        self.assertEqual(metrics, repeated)

    def test_compare_is_two_actual_controllers_on_the_same_scene(self):
        result = self.app.simulate(dict(seed=918273, controllers=[dict(controller="goal"), dict(controller="route")]), compare=True)
        left, right = result["runs"]
        self.assertEqual(result["kind"], "comparison")
        self.assertEqual(left["replay"]["start"], right["replay"]["start"])
        self.assertEqual(left["replay"]["goal"], right["replay"]["goal"])
        self.assertEqual(left["replay"]["frames"][0]["obstacles"], right["replay"]["frames"][0]["obstacles"])
        self.assertEqual([r["metrics"]["controller"] for r in result["runs"]], ["goal", "route"])

    def test_validation_rejects_bad_seeds_and_unknown_fields(self):
        for seed in (True, 1.5, "12", -1, 2**53, None):
            with self.subTest(seed=seed), self.assertRaises(APIError):
                validate_request(dict(seed=seed, controller="goal"))
        for extra in (dict(controller="unknown"), dict(mode="other"), dict(training_seed=3), dict(path="policy.zip")):
            with self.subTest(extra=extra), self.assertRaises(APIError):
                validate_request(dict(seed=2, controller="goal") | extra)
        self.assertEqual(validate_request(dict(seed=2**53 - 1, controller="goal"))["seed"], 2**53 - 1)
        with self.assertRaises(APIError):
            validate_request(dict(seed=1, controllers=[dict(controller="goal")]), compare=True)

    def test_custom_geometry_is_used_without_changing_the_core(self):
        scene = dict(start=[2000, 10000], goal=[18000, 10000], static_circles=[[10000, 10000, 1500]])
        first = self.app.simulate(dict(seed=123, controller="goal", custom_map=scene))["runs"][0]
        replay = first["replay"]
        self.assertEqual(replay["start"], scene["start"])
        self.assertEqual(replay["goal"], scene["goal"])
        self.assertEqual(len(replay["frames"][0]["obstacles"]), 1)
        self.assertEqual(replay["frames"][0]["obstacles"][0]["radius"], 1500)
        self.assertEqual(first["metrics"]["reason"], "collision")
        self.assertEqual(first["metrics"]["initial_distance_m"], 16000)

    def test_custom_geometry_checks_finite_bounds_radius_and_endpoints(self):
        valid = dict(start=[1000, 1000], goal=[19000, 19000], static_circles=[])
        invalid = [valid | dict(start=[float("nan"), 1000]), valid | dict(goal=[20001, 0]),
                   valid | dict(static_circles=[[5000, 5000, 0]]),
                   valid | dict(static_circles=[[500, 500, 1000]]),
                   valid | dict(static_circles=[[1000, 1000, 500]]),
                   valid | dict(static_circles=[[10000, 10000, 1]] * 21),
                   valid | dict(goal=[1000, 1000]), valid | dict(dynamic=[])]
        for scene in invalid:
            with self.subTest(scene=scene), self.assertRaises(APIError):
                validate_request(dict(seed=1, controller="goal", custom_map=scene))

    def test_no_models_is_a_working_geometry_application(self):
        available = self.app.availability()
        self.assertFalse(available["models_configured"])
        self.assertEqual(available["available_models"], [])
        with self.assertRaises(APIError) as caught:
            self.app.simulate(dict(seed=99, controller="ppo"))
        self.assertEqual(caught.exception.status, 422)

    def test_config_model_and_normalizer_hashes_and_metadata(self):
        folder = self.root / "models" / "baseline-seed0"
        folder.mkdir(parents=True)
        policy, normalization = b"policy fixture", b"normalization fixture"
        (folder / "policy.zip").write_bytes(policy)
        (folder / "vecnormalize.pkl").write_bytes(normalization)
        config = dict(training=dict(mode="baseline", seed=0), observation_dim=12, status="complete",
                      checkpoint_sha256=hashlib.sha256(policy).hexdigest(),
                      normalization_sha256=hashlib.sha256(normalization).hexdigest())
        (folder / "config.json").write_text(json.dumps(config), encoding="utf-8")
        app = PlanningApp(data_root=self.root / "other", model_root=self.root / "models")
        model = app.availability()["available_models"][0]
        self.assertEqual(model["mode"], "baseline")
        self.assertTrue(model["available"])
        self.assertEqual(len(model["checksums"]["config_sha256"]), 64)
        (folder / "policy.zip").write_bytes(b"tampered")
        self.assertFalse(app.availability()["available_models"][0]["available"])
        (folder / "policy.zip").write_bytes(policy)
        (folder / "vecnormalize.pkl").write_bytes(b"tampered")
        self.assertFalse(app.availability()["available_models"][0]["available"])
        (folder / "vecnormalize.pkl").write_bytes(normalization)
        config["training"]["mode"] = "risk"
        (folder / "config.json").write_text(json.dumps(config), encoding="utf-8")
        self.assertFalse(app.availability()["available_models"][0]["available"])

    def test_history_survives_restart_and_ids_are_allowlisted(self):
        result = self.app.simulate(dict(seed=76243, controller="goal"))
        restarted = PlanningApp(data_root=self.root / "sessions")
        self.assertEqual(restarted.history()["sessions"][0]["id"], result["id"])
        self.assertEqual(restarted.session(result["id"]), result)
        for session_id in ("../viewer", "x" * 32, "a" * 31, "/etc/passwd"):
            with self.subTest(session_id=session_id), self.assertRaises(APIError):
                restarted.session(session_id)

    def test_missing_study_and_later_published_study(self):
        self.assertFalse(self.app.study()["available"])
        viewer = dict(study=dict(groups=[], phase="confirmatory"), replays=[])
        self.app.study_path.write_text(json.dumps(viewer), encoding="utf-8")
        self.assertEqual(self.app.study()["viewer"], viewer)

    def test_only_one_simulation_is_allowed_at_a_time(self):
        with self.app.simulation_lock:
            with self.assertRaises(APIError) as caught:
                self.app.simulate(dict(seed=1, controller="goal"))
        self.assertEqual(caught.exception.status, 409)


class PlanningHTTPTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="risknav-http-")
        cls.app = PlanningApp(data_root=Path(cls.tmp.name) / "sessions")
        cls.server = create_server(cls.app, port=0)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=5)
        cls.tmp.cleanup()

    def request(self, method, path, body=None, headers=None):
        connection = HTTPConnection("127.0.0.1", self.server.server_port, timeout=30)
        connection.request(method, path, body, headers or {})
        response = connection.getresponse()
        result = response.status, response.getheaders(), response.read()
        connection.close()
        return result

    def test_film_ranges_support_seeking_but_only_for_published_media(self):
        for page in ("/films.html", "/city/recordings.js", "/city/films.js", "/city/films.css"):
            self.assertEqual(self.request("GET", page)[0], 200)
        for key in ("housing", "dense", "homes", "survey", "waterfront", "woodland", "roundabout", "diversion", "long"):
            self.assertEqual(self.request("GET", "/videos/"+key+".jpg")[2][:2], b"\xff\xd8")
            self.assertEqual(self.request("GET", "/videos/"+key+".webp")[2][8:12], b"WEBP")
            url = "/videos/"+key+".mp4"
            status, headers, data = self.request("GET", url, headers={"Range": "bytes=0-31"})
            self.assertEqual(status, 206)
            self.assertEqual(len(data), 32)
            self.assertIn(b"ftyp", data)
            self.assertEqual(dict(headers)["Content-Type"], "video/mp4")
            size = int(dict(headers)["Content-Range"].split("/")[1])
            self.assertGreater(size, 100000)
            suffix = self.request("GET", url, headers={"Range": "bytes=-8"})
            tail = self.request("GET", url, headers={"Range": f"bytes={size-8}-"})
            self.assertEqual(tail[0], 206)
            self.assertEqual(len(suffix[2]), 8)
            self.assertEqual(suffix[2], tail[2])
            for item in ("bytes=9-5", "bytes=-0", "bytes=11-12,14-15", "bytes=999999999999-"):
                self.assertEqual(self.request("GET", url, headers={"Range": item})[0], 416)
        self.assertEqual(self.request("GET", "/videos/unlisted.mp4")[0], 404)

    def test_http_validation_static_allowlist_and_body_limits(self):
        self.assertEqual(self.request("GET", "/city/packs/program.js?v=test")[0], 200)
        self.assertEqual(self.request("GET", "/city/packs/data-0.js")[0], 200)
        self.assertEqual(self.request("GET", "/city/packs/private.js")[0], 404)
        self.assertEqual(self.request("GET", "/city/packs/../flight.js")[0], 404)
        self.assertEqual(self.request("GET", "/")[0], 200)
        for path in ("/index.html", "/lab.html", "/city/flight.js", "/city/site.css",
                     "/telemetry.html", "/telemetry.css", "/telemetry.js",
                     "/results/telemetry/windows.js", "/icons/play.svg"):
            self.assertEqual(self.request("GET", path)[0], 200)
        self.assertEqual(self.request("GET", "/runs/v102-ros1.json")[0], 404)
        self.assertEqual(self.request("GET", "/../../env.py")[0], 404)
        self.assertEqual(self.request("GET", "/api/export/../../env.py")[0], 404)
        for body in (b'{"seed":NaN}', b"[]", b"{", b'{"seed":1,"seed":2}'):
            status, _, payload = self.request("POST", "/api/simulate", body, {"Content-Type": "application/json"})
            self.assertEqual(status, 400)
            self.assertIn("error", json.loads(payload))
        self.assertEqual(self.request("POST", "/api/simulate", b"x" * 65537,
                                      {"Content-Type": "application/json"})[0], 413)
        self.assertEqual(self.request("POST", "/api/simulate", b"{}", {"Content-Type": "text/plain"})[0], 415)
        self.assertEqual(self.request("POST", "/api/simulate", b"{}", {
            "Content-Type": "application/json", "Origin": "https://example.com"})[0], 403)

    def test_http_runs_a_new_simulation_and_exports_the_same_session(self):
        status, _, body = self.request("POST", "/api/simulate", json.dumps(dict(seed=381928, controller="goal")),
                                      {"Content-Type": "application/json"})
        self.assertEqual(status, 201)
        result = json.loads(body)
        status, headers, exported = self.request("GET", "/api/export/" + result["id"])
        self.assertEqual(status, 200)
        self.assertIn("attachment", dict(headers)["Content-Disposition"])
        self.assertEqual(json.loads(exported), result)


if __name__ == "__main__":
    unittest.main()
