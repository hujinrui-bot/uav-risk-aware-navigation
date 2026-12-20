"""Gymnasium flight arena implementing the benchmark's published task model.

For provenance and differences from the research environment see README.md.
Only the two state representations used by the released models are supported.
"""

import gymnasium as gym
import numpy as np

from .scenarios import World, advance, configure


def altitude(point, phase):
    x, y = (point / World.MAP_SIZE * 4.) * np.pi + phase
    signal = (np.sin(x) * np.cos(y) + .5 * np.sin(2*x + y)
              + .25 * np.cos(3*x - 2*y) + .125 * np.sin(5*x) * np.cos(5*y))
    return float(np.clip((signal + 1.875) / 3.75, 0, 1))


def shaping(old_range, delta, yaw, rate, height, penetration):
    progress = (old_range - np.linalg.norm(delta)) / (World.DT * World.UAV_SPEED)
    angular_error = abs((np.arctan2(delta[1], delta[0]) - yaw + np.pi) % (2*np.pi) - np.pi)
    return (-.05 + (.5 * progress if progress > 0 else -2 * progress**2)
            + .05 * (1 - angular_error / np.pi) - .08 * rate**2
            - .05 * height - 10 * sum(ratio**3 for ratio in penetration))


class FlightArena(gym.Env):
    cfg = World

    def __init__(self):
        super().__init__()
        self.action_space = gym.spaces.Box(-1., 1., (1,), np.float32)
        self.observation_space = gym.spaces.Box(-np.inf, np.inf, (12,), np.float32)

    def reset(self, *, seed=None, options=None):
        super().reset(seed=seed)
        scene = (options or {}).get("scene")
        configure(self, scene)
        self.custom = scene is not None
        self.pos = self.start_pos.copy()
        self.yaw = np.arctan2(*(self.goal_pos - self.pos)[::-1])
        self.yaw_rate = 0.
        self.step_count = 0
        return self.baseline(), {}

    def zones(self, hard):
        fixed, mobile = ((self.static_nfz, self.dyn_obs_list) if hard
                         else (self.static_threats, self.dyn_threat_list))
        for x, y, radius in fixed:
            yield np.array([x, y]), radius
        for obj in mobile:
            yield obj["pos"], obj["radius"]

    def baseline(self):
        centers = [row[:2] for row in self.static_nfz + self.static_threats]
        centers.extend(obj["pos"] for obj in self.dyn_obs_list + self.dyn_threat_list)
        relative = np.array([self.goal_pos, *centers]) - self.pos
        ranges = np.linalg.norm(relative, axis=1)
        closest = np.argsort(ranges[1:], kind="stable")[:5] + 1
        indices = np.r_[0, closest]
        dx, dy = relative[indices].T
        state = np.tile(np.array([2., 0.], np.float32), (6, 1))
        state[:len(indices), 0] = ranges[indices] / World.MAP_SIZE
        state[:len(indices), 1] = np.sin(np.arctan2(dy, dx) - self.yaw)
        return state.ravel()

    def step(self, action):
        distance = np.linalg.norm(self.goal_pos - self.pos)
        self.yaw_rate = action[0] * World.MAX_YAW_RATE
        self.yaw += self.yaw_rate * World.DT
        direction = np.array([np.cos(self.yaw), np.sin(self.yaw)])
        self.pos = self.pos + direction * (World.DT * World.UAV_SPEED)
        if self.pos.min() < 0 or self.pos.max() > World.MAP_SIZE:
            return self.baseline(), -150., True, False, dict(
                reason="out_of_bounds", is_success=0, is_collision=1)

        # The reference clock updates patrols at t=0 on the first transition.
        advance(self.dyn_obs_list + self.dyn_threat_list, self.step_count)
        self.step_count += 1
        delta = self.goal_pos - self.pos
        exposure = [max(0., 1. - np.linalg.norm(c - self.pos) / r) for c, r in self.zones(False)]
        reward = shaping(distance, delta, self.yaw, self.yaw_rate, altitude(self.pos, self.phase), exposure)
        collision = any(np.linalg.norm(c - self.pos) < r for c, r in self.zones(True))
        reached = np.linalg.norm(delta) < World.ARRIVAL
        done = bool(reached or collision)
        info = dict(is_success=int(reached), is_collision=int(collision and not reached))
        if done:
            reward += 150. * (int(reached) - int(collision))
            info["reason"] = "goal_reached" if reached else "collision"
        else:
            reward = np.clip(reward, -2., 2.)
        return self.baseline(), float(reward), done, self.step_count >= World.LIMIT, info
