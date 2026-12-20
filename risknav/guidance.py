"""Known-static-map A* guidance and causal receding-horizon local control."""

from dataclasses import dataclass
from functools import lru_cache

import networkx as nx
import numpy as np

from .safety import FilterDecision, segment_clearance


def _clear_segments(starts, ends, circles, margin):
    clear = np.ones(len(starts), dtype=bool)
    for x, y, radius in circles:
        center = np.array([x, y])
        clear &= segment_clearance(center - starts, center - ends, radius) >= margin - 1e-8
    return clear


@lru_cache(maxsize=512)
def _cached_route(start, goal, circles, map_size, spacing, margin):
    start, goal = np.array(start), np.array(goal)
    if (np.any(start < margin) or np.any(goal < margin)
            or np.any(start > map_size - margin) or np.any(goal > map_size - margin)):
        return ()
    if _clear_segments(start[None], goal[None], circles, margin)[0]:
        return (tuple(start), tuple(goal))
    axis = np.arange(margin, map_size - margin + 1e-8, spacing)
    size = len(axis)
    coordinates = np.stack(np.meshgrid(axis, axis, indexing="ij"), -1).reshape(-1, 2)
    free = _clear_segments(coordinates, coordinates, circles, margin)
    graph = nx.Graph()
    graph.add_nodes_from(np.flatnonzero(free).tolist())
    for dx, dy in ((0, 1), (1, -1), (1, 0), (1, 1)):
        x, y = np.meshgrid(np.arange(size), np.arange(size), indexing="ij")
        valid = (x + dx < size) & (y + dy >= 0) & (y + dy < size)
        left, right = (x[valid] * size + y[valid]), ((x[valid] + dx) * size + y[valid] + dy)
        valid = free[left] & free[right]
        left, right = left[valid], right[valid]
        keep = _clear_segments(coordinates[left], coordinates[right], circles, margin)
        length = spacing * np.hypot(dx, dy)
        graph.add_weighted_edges_from((int(a), int(b), length) for a, b in zip(left[keep], right[keep]))
    positions = {int(index): point for index, point in enumerate(coordinates) if free[index]}
    for name, point in (("start", start), ("goal", goal)):
        positions[name] = point
        graph.add_node(name)
        nearest = np.argsort(np.linalg.norm(coordinates - point, axis=1))[:64]
        nearest = nearest[free[nearest]]
        visible = _clear_segments(np.repeat(point[None], len(nearest), axis=0), coordinates[nearest], circles, margin)
        for index in nearest[visible][:12]:
            graph.add_edge(name, int(index), weight=float(np.linalg.norm(coordinates[index] - point)))
    try:
        nodes = nx.astar_path(graph, "start", "goal",
            heuristic=lambda first, second: float(np.linalg.norm(positions[first] - positions[second])), weight="weight")
    except nx.NetworkXNoPath:
        return ()
    path = np.array([positions[node] for node in nodes])
    # String pulling retains only line segments that satisfy the inflated map.
    smoothed = [path[0]]
    index = 0
    while index < len(path) - 1:
        indices = np.arange(index + 1, len(path))
        visible = _clear_segments(np.repeat(path[index][None], len(indices), axis=0), path[indices], circles, margin)
        next_index = int(indices[np.flatnonzero(visible)[-1]])
        smoothed.append(path[next_index])
        index = next_index
    return tuple(tuple(point) for point in smoothed)


def plan_route(start, goal, obstacles, map_size, spacing=250., margin=150.):
    circles = tuple(sorted((float(obj.position[0]), float(obj.position[1]), float(obj.radius))
        for obj in obstacles if obj.kind == "static_nfz"))
    return np.asarray(_cached_route(tuple(start), tuple(goal), circles, float(map_size),
                                    float(spacing), float(margin)), dtype=float).reshape(-1, 2)


@dataclass(frozen=True)
class GuidanceConfig:
    spacing_m: float = 250.
    margin_m: float = 150.
    lookahead_m: float = 800.
    horizon_steps: int = 12
    candidates: int = 21
    policy_weight: float = .02


class RouteController:
    def __init__(self, config=None):
        self.config = config or GuidanceConfig()

    def reset(self, position, goal, obstacles, map_size):
        self.goal = np.asarray(goal, dtype=float)
        self.route = plan_route(position, goal, obstacles, map_size,
                                self.config.spacing_m, self.config.margin_m)
        self.no_route = len(self.route) < 2
        if self.no_route:
            self.route = np.array([position, goal], dtype=float)
        vectors = np.diff(self.route, axis=0)
        self.segment_lengths = np.linalg.norm(vectors, axis=1)
        self.arc = np.r_[0., np.cumsum(self.segment_lengths)]
        self.previous_action = 0.

    def targets(self, positions):
        positions = np.atleast_2d(positions)
        starts, vectors = self.route[:-1], np.diff(self.route, axis=0)
        length_squared = np.maximum(self.segment_lengths ** 2, 1e-12)
        fractions = np.clip(np.sum((positions[:, None] - starts[None]) * vectors[None], axis=-1) / length_squared, 0., 1.)
        projections = starts[None] + fractions[:, :, None] * vectors[None]
        distances = np.linalg.norm(projections - positions[:, None], axis=-1)
        nearest = np.argmin(distances, axis=1)
        rows = np.arange(len(positions))
        progress = self.arc[nearest] + fractions[rows, nearest] * self.segment_lengths[nearest]
        target_arc = np.minimum(progress + self.config.lookahead_m, self.arc[-1])
        segment = np.clip(np.searchsorted(self.arc, target_arc, side="right") - 1, 0, len(vectors) - 1)
        weight = (target_arc - self.arc[segment]) / np.maximum(self.segment_lengths[segment], 1e-12)
        return starts[segment] + weight[:, None] * vectors[segment], distances[rows, nearest], progress

    def select(self, position, yaw, obstacles, proposed, *, map_size, speed, dt, max_yaw_rate):
        actions = np.r_[float(np.clip(proposed, -1, 1)), np.linspace(-1, 1, self.config.candidates)]
        count = len(actions)
        positions = np.repeat(np.asarray(position, dtype=float)[None], count, axis=0)
        headings = np.full(count, yaw)
        minimum = np.full(count, np.inf)
        path_error = np.zeros(count)
        threat_cost = np.zeros(count)
        hard = [obj for obj in obstacles if obj.hard]
        soft = [obj for obj in obstacles if not obj.hard]
        _, _, initial_progress = self.targets(positions[:1])
        first_target = self.targets(positions[:1])[0][0]
        first_bearing = np.arctan2(first_target[1] - position[1], first_target[0] - position[0])
        reference = np.clip(((first_bearing - yaw + np.pi) % (2*np.pi) - np.pi) / (max_yaw_rate * dt), -1, 1)
        biases = actions - reference
        for step in range(self.config.horizon_steps):
            if step == 0:
                commands = actions
            else:
                target, deviation, _ = self.targets(positions)
                desired = np.arctan2(target[:, 1] - positions[:, 1], target[:, 0] - positions[:, 0])
                error = (desired - headings + np.pi) % (2*np.pi) - np.pi
                commands = np.clip(error / (max_yaw_rate * dt) + biases * (.72 ** step), -1, 1)
                path_error += deviation / 1000.
            headings += commands * max_yaw_rate * dt
            end = positions + speed * dt * np.column_stack([np.cos(headings), np.sin(headings)])
            walls = np.min(np.column_stack([positions, map_size - positions, end, map_size - end]), axis=1)
            minimum = np.minimum(minimum, walls)
            for obj in hard:
                start_relative = obj.position + step * dt * obj.velocity - positions
                end_relative = obj.position + (step + 1) * dt * obj.velocity - end
                minimum = np.minimum(minimum, segment_clearance(start_relative, end_relative, obj.radius))
            for obj in soft:
                distance = np.linalg.norm(obj.position + (step+1)*dt*obj.velocity - end, axis=1)
                threat_cost += np.maximum(0, 1-distance/obj.radius) ** 2
            positions = end
        _, terminal_error, progress = self.targets(positions)
        # The policy term is explicit: geometry can override it when it stalls.
        score = (-(progress - initial_progress[0]) / 1000. + .3 * terminal_error/1000.
                 + .08 * path_error + .08 * threat_cost + .25 * (actions-reference)**2
                 + .03 * (actions-self.previous_action)**2 + self.config.policy_weight * (actions-proposed)**2)
        feasible = minimum >= self.config.margin_m
        if np.any(feasible):
            index = int(np.argmin(np.where(feasible, score, np.inf)))
        else:
            best = np.isclose(minimum, np.max(minimum), atol=1e-8, rtol=0)
            index = int(np.argmin(np.where(best, score, np.inf)))
        self.previous_action = actions[index]
        return FilterDecision(np.array([actions[index]], dtype=np.float32),
            bool(abs(actions[index]-proposed) > 1e-6), bool(np.any(feasible)),
            float(minimum[0]), float(minimum[index]))
