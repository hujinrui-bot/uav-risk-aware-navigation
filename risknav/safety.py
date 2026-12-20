from dataclasses import dataclass

import numpy as np


def segment_clearance(start, end, radius):
    """Minimum signed disk clearance of relative line segments; supports batches."""
    start, end = np.asarray(start, dtype=float), np.asarray(end, dtype=float)
    delta = end - start
    squared = np.sum(delta * delta, axis=-1)
    projection = -np.sum(start * delta, axis=-1) / np.maximum(squared, 1e-12)
    fraction = np.clip(projection, 0., 1.)
    closest = start + np.expand_dims(fraction, -1) * delta
    return np.linalg.norm(closest, axis=-1) - radius


def time_to_collision(relative_position, relative_velocity, radius, cap=60.):
    position = np.asarray(relative_position, dtype=float)
    velocity = np.asarray(relative_velocity, dtype=float)
    c = float(position @ position - radius * radius)
    if c <= 0:
        return 0.
    a = float(velocity @ velocity)
    b = float(2 * position @ velocity)
    discriminant = b * b - 4 * a * c
    if a < 1e-12 or b >= 0 or discriminant < 0:
        return cap
    root = (-b - np.sqrt(discriminant)) / (2 * a)
    return float(np.clip(root, 0., cap))


@dataclass(frozen=True)
class FilterConfig:
    horizon_steps: int = 8
    candidates: int = 41
    margin_m: float = 150.

    def __post_init__(self):
        if (not isinstance(self.horizon_steps, int) or self.horizon_steps < 1
                or not isinstance(self.candidates, int) or self.candidates < 3
                or self.candidates % 2 == 0
                or not np.isfinite(self.margin_m) or self.margin_m < 0):
            raise ValueError("invalid filter horizon, candidate count, or margin")


@dataclass
class FilterDecision:
    action: np.ndarray
    intervened: bool
    feasible: bool
    proposed_clearance: float
    executed_clearance: float


class SafetyFilter:
    def __init__(self, config=None):
        self.config = config or FilterConfig()

    def select(self, position, yaw, obstacles, proposed, *, map_size, speed, dt, max_yaw_rate):
        proposed = float(np.clip(proposed, -1., 1.))
        actions = np.r_[proposed, np.linspace(-1., 1., self.config.candidates)]
        positions = np.repeat(np.asarray(position, dtype=float)[None], len(actions), axis=0)
        headings = np.full(len(actions), yaw, dtype=float)
        minimum = np.full(len(actions), np.inf)
        hard = [o for o in obstacles if o.hard]
        centers = np.array([o.position for o in hard], dtype=float).reshape(-1, 2)
        velocities = np.array([o.velocity for o in hard], dtype=float).reshape(-1, 2)
        radii = np.array([o.radius for o in hard])
        for step in range(self.config.horizon_steps):
            headings += actions * max_yaw_rate * dt
            end = positions + speed * dt * np.column_stack((np.cos(headings), np.sin(headings)))
            # Both endpoints suffice for straight segments inside a convex square.
            wall = np.min(np.column_stack((positions, map_size - positions, end, map_size - end)),
                          axis=1)
            minimum = np.minimum(minimum, wall)
            if hard:
                relative_start = centers[None] + step * dt * velocities[None] - positions[:, None]
                relative_end = centers[None] + (step + 1) * dt * velocities[None] - end[:, None]
                clearance = segment_clearance(relative_start, relative_end, radii[None])
                minimum = np.minimum(minimum, np.min(clearance, axis=1))
            positions = end
        feasible = minimum >= self.config.margin_m - 1e-9
        deviation = np.abs(actions - proposed)
        if feasible[0]:
            chosen = 0
        elif np.any(feasible):
            indices = np.flatnonzero(feasible)
            chosen = indices[np.argmin(deviation[indices])]
        else:
            indices = np.flatnonzero(np.isclose(minimum, np.max(minimum), atol=1e-9, rtol=0))
            chosen = indices[np.argmin(deviation[indices])]
        return FilterDecision(np.array([actions[chosen]], dtype=np.float32),
                              bool(abs(actions[chosen] - proposed) > 1e-6), bool(np.any(feasible)),
                              float(minimum[0]), float(minimum[chosen]))
