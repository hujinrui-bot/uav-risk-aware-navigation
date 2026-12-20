import json
from pathlib import Path
import unittest

import numpy as np

from risknav.environment import RiskNavEnv
from risknav.service import APIError, PlanningApp, validate_map


ROOT = Path(__file__).resolve().parents[1]


class SimulatorTests(unittest.TestCase):
    def test_archived_reference_paths_match_using_only_executed_turns(self):
        viewer = json.loads((ROOT / "docs/results/quality-v2/viewer.json").read_text(encoding="utf-8"))
        self.assertEqual(len(viewer["replays"]), 9)
        for trace in viewer["replays"]:
            with self.subTest(controller=trace["controller"], mode=trace["mode"]):
                sim = RiskNavEnv("baseline")
                obs, _ = sim.reset(seed=trace["seed"])
                self.assertEqual(obs.shape, (12,))
                np.testing.assert_allclose(sim.unwrapped.pos, trace["start"], atol=1e-7, rtol=0)
                positions = []
                for frame in trace["frames"][1:]:
                    _, _, ended, truncated, info = sim.step(np.asarray([frame["executed"]], np.float32))
                    positions.append(sim.unwrapped.pos.copy())
                    if ended or truncated:
                        break
                expected = [[f["x"], f["y"]] for f in trace["frames"][1:]]
                np.testing.assert_allclose(positions, expected, atol=1e-6, rtol=0)
                self.assertEqual(info.get("reason", "timeout"), trace["reason"])

    def test_custom_crossing_is_physical_and_identical_for_both_controllers(self):
        import tempfile
        scenario = dict(start=[2000, 10000], goal=[18000, 10000], static_circles=[],
                        moving_circles=[[10000, 6000, 10000, 14000, 450, 50]])
        with tempfile.TemporaryDirectory() as folder:
            result = PlanningApp(data_root=folder).simulate(dict(seed=17, custom_map=scenario,
                controllers=[dict(controller="goal"), dict(controller="route_mpc")]), compare=True)
        left, right = result["runs"]
        self.assertEqual(left["metrics"]["reason"], "collision")
        for run in (left, right):
            frames = run["replay"]["frames"]
            self.assertEqual(frames[0]["obstacles"][0]["kind"], "dynamic_nfz")
            self.assertAlmostEqual(frames[11]["obstacles"][0]["y"], 6500.)
            self.assertEqual(frames[0]["obstacles"], left["replay"]["frames"][0]["obstacles"])

    def test_custom_constraints_and_no_patrol_lookahead(self):
        config = dict(start=[1000, 1000], goal=[19000, 19000], static_circles=[])
        for bad in ([0, 0, 10000, 14000, 450, 50], [5000, 5000, 5000, 5000, 50, 20],
                    [8000, 8000, 9000, 9000, 50, 0], [1000, 1000, 5000, 5000, 100, 45]):
            with self.assertRaises(APIError):
                validate_map(dict(config, moving_circles=[bad]))
        sim = RiskNavEnv()
        observations = []
        for end in (3000, 15000):
            scene = dict(config, moving_circles=[[5000, 5000, end, 5000, 250, 50]])
            obs, _ = sim.reset(seed=2, options={"scene": validate_map(scene)})
            observations.append(obs)
        np.testing.assert_array_equal(*observations)

    def test_custom_contact_between_steps_blocks_false_success(self):
        scene = validate_map(dict(start=[1000, 1000], goal=[2000, 1000],
                                  static_circles=[[1550, 1000, 20]]))
        sim = RiskNavEnv("baseline")
        sim.reset(seed=0, options={"scene": scene})
        for step in range(6):
            _, _, done, _, info = sim.step(np.array([0.], np.float32))
        self.assertTrue(done)
        self.assertEqual(info["reason"], "collision")
        self.assertLess(info["risknav"]["minimum_swept_hard_clearance_m"], 0)
