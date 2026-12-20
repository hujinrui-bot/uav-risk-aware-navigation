from dataclasses import dataclass

import numpy as np

from .safety import time_to_collision


TYPES = ("static_nfz", "static_threat", "dynamic_nfz", "dynamic_threat")
TTC_CAP = 60.0
OBSERVATION_DIM = 69


@dataclass
class Obstacle:
    key: str
    position: np.ndarray
    radius: float
    kind: str
    velocity: np.ndarray

    @property
    def hard(self):
        return self.kind in ("static_nfz", "dynamic_nfz")


def current_obstacles(env):
    """Read current geometry only; do not inspect hidden patrol endpoints."""
    obstacles = []
    for kind, objects in (("static_nfz", env.static_nfz),
                          ("static_threat", env.static_threats),
                          ("dynamic_nfz", env.dyn_obs_list),
                          ("dynamic_threat", env.dyn_threat_list)):
        for index, obj in enumerate(objects):
            dynamic = kind.startswith("dynamic")
            position = np.array(obj["pos"] if dynamic else obj[:2], dtype=float)
            radius = float(obj["radius"] if dynamic else obj[2])
            obstacles.append(Obstacle(f"{kind}:{index}", position, radius, kind, np.zeros(2)))
    return obstacles


class CausalTracker:
    def reset(self, env):
        self.previous = {o.key: o.position for o in current_obstacles(env)}
        self.velocities = {}

    def update(self, env):
        for obj in current_obstacles(env):
            previous = self.previous.get(obj.key, obj.position)
            self.velocities[obj.key] = (obj.position - previous) / env.cfg.DT
            self.previous[obj.key] = obj.position

    def obstacles(self, env):
        objects = current_obstacles(env)
        for obj in objects:
            if obj.kind.startswith("dynamic"):
                obj.velocity = self.velocities.get(obj.key, np.zeros(2)).copy()
        return objects


def risk_observation(env, obstacles):
    scale = env.cfg.MAP_SIZE
    heading = np.array([np.cos(env.yaw), np.sin(env.yaw)])
    rotation = np.array([[heading[0], heading[1]], [-heading[1], heading[0]]])
    goal = env.goal_pos - env.pos
    bearing = np.arctan2(goal[1], goal[0]) - env.yaw
    x, y = env.pos
    features = [np.linalg.norm(goal) / scale, np.sin(bearing), np.cos(bearing),
                x / scale, (scale - x) / scale, y / scale, (scale - y) / scale,
                np.sin(env.yaw), np.cos(env.yaw)]
    ordered = sorted(obstacles, key=lambda o: (np.linalg.norm(o.position - env.pos) - o.radius,
                                               o.key))[:5]
    for obj in ordered:
        relative = obj.position - env.pos
        distance = np.linalg.norm(relative)
        angle = np.arctan2(relative[1], relative[0]) - env.yaw
        velocity = obj.velocity - env.cfg.UAV_SPEED * heading
        body_velocity = rotation @ velocity / (2 * env.cfg.UAV_SPEED)
        features.extend([1., (distance - obj.radius) / scale, obj.radius / scale,
                         np.sin(angle), np.cos(angle),
                         *[float(obj.kind == kind) for kind in TYPES],
                         *body_velocity,
                         time_to_collision(relative, velocity, obj.radius, TTC_CAP) / TTC_CAP])
    features.extend([0.] * (12 * (5 - len(ordered))))
    return np.asarray(features, dtype=np.float32)
