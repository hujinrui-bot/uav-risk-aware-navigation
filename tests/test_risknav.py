import copy
import unittest

import numpy as np
from gymnasium.utils.env_checker import check_env

from risknav.simulator import FlightArena
from risknav.environment import RiskNavEnv
from risknav.safety import FilterConfig, SafetyFilter, segment_clearance, time_to_collision


def fixed_env(mode="risk", shield=False):
    env = RiskNavEnv(observation_mode=mode, filter_config=FilterConfig() if shield else None)
    env.reset(seed=7)
    base = env.unwrapped
    base.pos = np.array([10000.0, 10000.0])
    base.start_pos = base.pos.copy()
    base.goal_pos = np.array([18000.0, 10000.0])
    base.yaw = 0.0
    base.static_nfz = []
    base.static_threats = []
    base.dyn_obs_list = []
    base.dyn_threat_list = []
    env.tracker.reset(base)
    return env


class GeometryTests(unittest.TestCase):
    def test_sweep_detects_crossing_missed_by_endpoint_checks(self):
        self.assertAlmostEqual(segment_clearance([-2, 0], [2, 0], 1), -1)
        self.assertAlmostEqual(segment_clearance([2, 2], [2, 2], 1), np.sqrt(8) - 1)

    def test_ttc_uses_collision_root_not_time_of_closest_approach(self):
        self.assertAlmostEqual(time_to_collision([1000, 0], [-100, 0], 200), 8)
        self.assertEqual(time_to_collision([1000, 0], [100, 0], 200), 60)
        self.assertEqual(time_to_collision([1000, 500], [-100, 0], 200), 60)
        self.assertEqual(time_to_collision([10, 0], [0, 0], 200), 0)


class ObservationTests(unittest.TestCase):
    def test_risk_features_encode_boundary_radius_type_and_walls(self):
        env = fixed_env()
        base = env.unwrapped
        base.static_nfz = [[10400, 10000, 100]]
        base.static_threats = [[11000, 10000, 900]]
        obs = env.observe()
        self.assertEqual(obs.shape, (69,))
        np.testing.assert_allclose(obs[:9], [.4, 0, 1, .5, .5, .5, .5, 0, 1])
        # The large threat has the closest boundary despite its farther center.
        np.testing.assert_allclose(obs[9:18], [1, .005, .045, 0, 1, 0, 1, 0, 0])
        np.testing.assert_allclose(obs[18:21], [-.5, 0, 1 / 60], rtol=1e-6)
        self.assertTrue(env.observation_space.contains(obs))

    def test_goal_cosine_disambiguates_front_from_back(self):
        env = fixed_env()
        env.unwrapped.goal_pos = np.array([9000.0, 10000.0])
        self.assertAlmostEqual(float(env.observe()[2]), -1)

    def test_velocity_uses_past_displacements_and_resets_without_future_leakage(self):
        env = fixed_env()
        obj = dict(pos=np.array([11000., 10000.]), start=np.array([11000., 10000.]),
                   end=np.array([11000., 16000.]), speed=75., radius=100.)
        env.unwrapped.dyn_obs_list = [obj]
        env.tracker.reset(env.unwrapped)
        initial = env.observe().copy()
        np.testing.assert_allclose(initial[18:20], [-.5, 0])
        obj["end"] = np.array([11000., 4000.])
        obj["speed"] = 9999.
        np.testing.assert_array_equal(initial, env.observe())
        obj["pos"] += [0, 50]
        env.tracker.update(env.unwrapped)
        np.testing.assert_allclose(env.observe()[18:20], [-.5, .25])
        env.reset(seed=7)
        np.testing.assert_allclose(env.tracker.obstacles(env.unwrapped)[-1].velocity, [0, 0])

    def test_sparse_padding_and_seed_repeatability(self):
        env = fixed_env()
        self.assertTrue(env.observation_space.contains(env.observe()))
        np.testing.assert_array_equal(env.observe()[9:], np.zeros(60, dtype=np.float32))
        first, _ = env.reset(seed=123)
        env.step(np.array([.1], dtype=np.float32))
        second, _ = env.reset(seed=123)
        np.testing.assert_array_equal(first, second)

    def test_unfiltered_wrapper_preserves_dynamics_and_rewards(self):
        original = FlightArena()
        wrapped = RiskNavEnv(observation_mode="baseline")
        left, _ = original.reset(seed=42)
        right, _ = wrapped.reset(seed=42)
        np.testing.assert_array_equal(left, right)
        for action in (0.0, .3, -.2):
            left = original.step(np.array([action], dtype=np.float32))
            right = wrapped.step(np.array([action], dtype=np.float32))
            np.testing.assert_array_equal(left[0], right[0])
            self.assertEqual(left[1:4], right[1:4])
            np.testing.assert_array_equal(original.pos, wrapped.unwrapped.pos)

    def test_gymnasium_contract_for_both_modes_and_shield(self):
        for mode, shield in (("baseline", False), ("risk", False), ("risk", True)):
            env = RiskNavEnv(observation_mode=mode,
                             filter_config=FilterConfig() if shield else None)
            check_env(env, skip_render_check=True)
            env.close()


class SafetyFilterTests(unittest.TestCase):
    def test_open_space_leaves_proposed_action_unchanged_without_mutation(self):
        env = fixed_env(shield=True)
        before = copy.deepcopy(env.unwrapped.pos)
        decision = env.filter_action(np.array([.123], dtype=np.float32))
        self.assertFalse(decision.intervened)
        self.assertAlmostEqual(float(decision.action[0]), .123, places=6)
        np.testing.assert_array_equal(before, env.unwrapped.pos)

    def test_filter_prevents_deterministic_wall_exit_and_reports_intervention(self):
        raw = fixed_env(mode="baseline")
        raw.unwrapped.pos = np.array([19900., 10000.])
        raw.unwrapped.yaw = 0.0
        raw.step(np.array([0.0], dtype=np.float32))
        _, _, failed, _, raw_info = raw.step(np.array([0.0], dtype=np.float32))
        self.assertTrue(failed)
        self.assertEqual(raw_info["reason"], "out_of_bounds")
        env = fixed_env(shield=True)
        env.unwrapped.pos = np.array([19900., 10000.])
        env.unwrapped.yaw = 0.0
        decision = env.filter_action(np.array([0.0], dtype=np.float32))
        self.assertTrue(decision.intervened)
        self.assertGreater(decision.executed_clearance, decision.proposed_clearance)
        for _ in range(12):
            _, _, terminated, truncated, info = env.step(np.array([0.0], dtype=np.float32))
            self.assertFalse(terminated or truncated)
        self.assertGreater(info["risknav"]["interventions"], 0)
        self.assertEqual(info["risknav"]["steps"], 12)

    def test_static_obstacle_requires_avoidance_but_soft_threat_does_not(self):
        env = fixed_env(shield=True)
        env.unwrapped.static_nfz = [[10500., 10000., 200.]]
        decision = env.filter_action(np.array([0.0], dtype=np.float32))
        self.assertTrue(decision.intervened)
        self.assertTrue(decision.feasible)
        self.assertGreaterEqual(decision.executed_clearance, 150.)
        env.unwrapped.static_threats = env.unwrapped.static_nfz
        env.unwrapped.static_nfz = []
        self.assertFalse(env.filter_action(np.array([0.0], dtype=np.float32)).intervened)

    def test_dynamic_relative_sweep_detects_between_sample_crossing(self):
        from risknav.observation import Obstacle
        shield = SafetyFilter(FilterConfig(horizon_steps=1, margin_m=0))
        obstacle = Obstacle("cross", np.array([10050., 10200.]), 50.,
                            "dynamic_nfz", np.array([0., -400.]))
        decision = shield.select(np.array([10000., 10000.]), 0., [obstacle], 0.,
                                 map_size=20000., speed=100., dt=1., max_yaw_rate=np.pi / 4)
        self.assertLess(decision.proposed_clearance, 0)

    def test_no_feasible_candidate_is_explicit(self):
        env = fixed_env(shield=True)
        env.unwrapped.static_nfz = [[10000., 10000., 1000.]]
        decision = env.filter_action(np.array([0.0], dtype=np.float32))
        self.assertFalse(decision.feasible)
        self.assertLess(decision.executed_clearance, 0)

    def test_invalid_filter_configuration_is_rejected(self):
        for kwargs in ({"horizon_steps": 0}, {"margin_m": -1}, {"candidates": 2}):
            with self.assertRaises(ValueError):
                FilterConfig(**kwargs)


if __name__ == "__main__":
    unittest.main()
