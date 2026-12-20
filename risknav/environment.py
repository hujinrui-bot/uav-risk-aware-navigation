import gymnasium as gym
import numpy as np
from gymnasium import spaces

from .simulator import FlightArena
from .observation import CausalTracker, OBSERVATION_DIM, risk_observation
from .safety import SafetyFilter, segment_clearance


class RiskNavEnv(gym.Wrapper):
    """Common sensing, action filtering and audit metrics for both map sources."""

    def __init__(self, observation_mode="risk", filter_config=None):
        if observation_mode not in ("baseline", "risk"):
            raise ValueError("observation_mode must be baseline or risk")
        super().__init__(FlightArena())
        self.observation_mode = observation_mode
        self.shield = SafetyFilter(filter_config) if filter_config is not None else None
        self.tracker = CausalTracker()
        if observation_mode == "risk":
            self.observation_space = spaces.Box(-np.inf, np.inf, (OBSERVATION_DIM,), np.float32)

    def observe(self):
        if self.observation_mode == "baseline":
            return self.env.baseline()
        return risk_observation(self.env, self.tracker.obstacles(self.env))

    def reset(self, *, seed=None, options=None):
        _, info = self.env.reset(seed=seed, options=options)
        self.tracker.reset(self.env)
        self.episode_steps = 0
        self.total_reward = 0.
        self.path_length = 0.
        self.initial_distance = float(np.linalg.norm(self.env.goal_pos - self.env.pos))
        self.minimum_clearance = self._point_clearance()
        self.interventions = 0
        self.infeasible_steps = 0
        self.threat_steps = 0
        self.last_info = {}
        return self.observe(), info

    def filter_action(self, action):
        if self.shield is None:
            raise ValueError("filter is disabled")
        cfg = self.env.cfg
        return self.shield.select(self.env.pos, self.env.yaw, self.tracker.obstacles(self.env),
                                  float(np.asarray(action).reshape(-1)[0]), map_size=cfg.MAP_SIZE,
                                  speed=cfg.UAV_SPEED, dt=cfg.DT, max_yaw_rate=cfg.MAX_YAW_RATE)

    def _point_clearance(self):
        position = self.env.pos
        values = [*position, *(self.env.cfg.MAP_SIZE - position)]
        values.extend(np.linalg.norm(o.position - position) - o.radius
                      for o in self.tracker.obstacles(self.env) if o.hard)
        return float(min(values))

    def step(self, action):
        action = np.asarray(action, dtype=np.float32)
        if action.shape != (1,) or not np.all(np.isfinite(action)):
            raise ValueError("action must be a finite vector of shape (1,)")
        action = np.clip(action, -1., 1.)
        decision = self.filter_action(action) if self.shield else None
        if decision:
            action = decision.action
            self.interventions += int(decision.intervened)
            self.infeasible_steps += int(not decision.feasible)
        previous_position = self.env.pos.copy()
        previous = {o.key: o for o in self.tracker.obstacles(self.env)}
        _, reward, terminated, truncated, info = self.env.step(action)
        self.tracker.update(self.env)
        self.episode_steps += 1
        self.path_length += float(np.linalg.norm(self.env.pos - previous_position))
        self.minimum_clearance = min(self.minimum_clearance, self._point_clearance())
        threat = False
        swept_contact = False
        for obj in self.tracker.obstacles(self.env):
            start = previous.get(obj.key, obj).position - previous_position
            end = obj.position - self.env.pos
            clearance = float(segment_clearance(start, end, obj.radius))
            if obj.hard:
                self.minimum_clearance = min(self.minimum_clearance, clearance)
                swept_contact |= bool(clearance <= 0.)
            elif clearance < 0:
                threat = True
        self.threat_steps += int(threat)
        # Custom maps may contain zones narrower than a 100 m step. For the
        # historical benchmark keep the endpoint label and audit sweeps separately.
        if self.env.custom and swept_contact and info.get("reason") != "collision":
            info.update(reason="collision", is_success=0, is_collision=1)
            terminated, reward = True, -150.
        self.total_reward += float(reward)
        self.last_info = dict(info)
        self.last_info["terminated"] = bool(terminated)
        self.last_info["truncated"] = bool(truncated)
        info["risknav"] = self.episode_record(completed=bool(terminated or truncated))
        if decision:
            info["filter"] = {"intervened": decision.intervened, "feasible": decision.feasible,
                              "proposed_clearance_m": decision.proposed_clearance,
                              "executed_clearance_m": decision.executed_clearance}
        return self.observe(), reward, terminated, truncated, info

    def episode_record(self, completed=False):
        reason = self.last_info.get("reason", "timeout" if completed else "training_cutoff")
        success = int(self.last_info.get("is_success", 0))
        return dict(completed=completed, reason=reason, success=success,
                    obstacle_collision=int(reason == "collision"),
                    boundary_collision=int(reason == "out_of_bounds"),
                    timeout=int(completed and reason == "timeout"),
                    terminated=bool(self.last_info.get("terminated", False)),
                    truncated=bool(self.last_info.get("truncated", False)),
                    reward=self.total_reward, steps=self.episode_steps,
                    path_length_m=self.path_length,
                    path_efficiency=self.initial_distance / self.path_length
                    if success and self.path_length > 0 else None,
                    minimum_swept_hard_clearance_m=self.minimum_clearance,
                    threat_fraction=self.threat_steps / max(1, self.episode_steps),
                    interventions=self.interventions,
                    intervention_rate=self.interventions / max(1, self.episode_steps),
                    infeasible_steps=self.infeasible_steps)
