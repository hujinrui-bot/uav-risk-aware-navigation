import unittest

import numpy as np

from risknav.guidance import RouteController, plan_route
from risknav.observation import Obstacle
from risknav.safety import segment_clearance
from risknav.quality import evaluation_seeds


class RouteGuidanceTests(unittest.TestCase):
    def test_phase_defaults_separate_development_and_confirmatory_scenes(self):
        self.assertEqual(evaluation_seeds("development", None, 10), list(range(20000, 20010)))
        self.assertEqual(evaluation_seeds("confirmatory", None, 40), list(range(40000, 40040)))

    def test_astar_route_detours_around_inflated_obstacle(self):
        obstacle = Obstacle("static:0", np.array([5000., 5000.]), 1000., "static_nfz", np.zeros(2))
        route = plan_route(np.array([1500., 5000.]), np.array([8500., 5000.]), [obstacle],
                           map_size=10000., spacing=250., margin=150.)
        self.assertGreater(len(route), 2)
        np.testing.assert_allclose(route[-1], [8500., 5000.])
        clearances = segment_clearance(obstacle.position - route[:-1], obstacle.position - route[1:], obstacle.radius)
        self.assertGreaterEqual(float(np.min(clearances)), 150. - 1e-8)

    def test_open_space_controller_makes_progress_despite_bad_policy(self):
        controller = RouteController()
        position = np.array([3000., 10000.])
        goal = np.array([17000., 10000.])
        yaw = 0.
        controller.reset(position, goal, [], map_size=20000.)
        for _ in range(150):
            decision = controller.select(position, yaw, [], proposed=.95,
                map_size=20000., speed=100., dt=1., max_yaw_rate=np.pi/4)
            yaw += float(decision.action[0]) * np.pi/4
            position += 100 * np.array([np.cos(yaw), np.sin(yaw)])
            if np.linalg.norm(goal - position) < 500:
                break
        self.assertLess(np.linalg.norm(goal - position), 500)

    def test_route_uses_static_geometry_and_does_not_require_future_motion(self):
        dynamic = Obstacle("dynamic:0", np.array([10000., 10000.]), 1000., "dynamic_nfz", np.array([0., 80.]))
        controller = RouteController()
        controller.reset(np.array([3000., 10000.]), np.array([17000., 10000.]), [dynamic], map_size=20000.)
        decision = controller.select(np.array([3000., 10000.]), 0., [dynamic], proposed=0.,
            map_size=20000., speed=100., dt=1., max_yaw_rate=np.pi/4)
        self.assertEqual(decision.action.shape, (1,))
        self.assertTrue(np.isfinite(decision.executed_clearance))

    def test_blocked_map_reports_no_route(self):
        obstacle = Obstacle("static:0", np.array([5000., 5000.]), 10000., "static_nfz", np.zeros(2))
        route = plan_route(np.array([1000., 1000.]), np.array([9000., 9000.]), [obstacle], map_size=10000.)
        self.assertEqual(route.shape, (0, 2))


if __name__ == "__main__":
    unittest.main()
