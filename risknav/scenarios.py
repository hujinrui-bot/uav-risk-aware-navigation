"""Scenario sampling for the 20 km benchmark and user-supplied patrols.

The sequence of random draws and distributions implements the protocol
documented in docs/QUALITY_V2_PROTOCOL.md. Do not reorder draws without
versioning the benchmark. The application never needs the legacy simulator.
"""

from itertools import product

import numpy as np


class World:
    MAP_SIZE = 20_000.
    UAV_SPEED = 100.
    DT = 1.
    MAX_YAW_RATE = np.pi / 4
    ARRIVAL = 500.
    LIMIT = 400


def patrol(a, b, radius, speed):
    return dict(start=a, end=b, pos=a.copy(), radius=radius, speed=speed)


def place_zones(rng, terminals, cells, radius):
    zones = []
    for cell in cells:
        # A fixed-radius draw was consumed by the recorded scene distribution.
        rng.random()
        width = World.MAP_SIZE / 3.
        lo, hi = np.asarray(cell) * width, (np.asarray(cell) + 1) * width
        for attempt in range(200):
            u = rng.random(2)
            if attempt < 100:
                center = (lo + radius) + u * ((hi - radius) - (lo + radius))
                gap = 1500
            else:
                center = radius + u * (World.MAP_SIZE - 2 * radius)
                gap = 500
            if (np.linalg.norm(terminals - center, axis=1) <= 3000 + radius).any():
                continue
            if all(np.linalg.norm(center - other[:2]) >= radius * 2 + gap for other in zones):
                break
        else:
            center = [radius, radius]
        zones.append([*center, radius])
    return zones


def crossing(rng, a, b, *, soft):
    if soft:
        bounds = [(.2, .5), (.6, .9), (3000, 3000), (60, 90)]
    else:
        bounds = [(.1, .4), (.5, .9), (1500, 2000), (50, 80)]
    lo, hi, radius, velocity = [rng.uniform(*limits) for limits in bounds]
    line = b - a
    normal = np.array([-line[1], line[0]]) / np.linalg.norm(line)
    middle = a + line * rng.uniform(lo, hi)
    offset = normal * rng.uniform(5000, 8000)
    pair = np.clip([middle + offset, middle - offset], radius, World.MAP_SIZE - radius)
    return patrol(*pair, radius, velocity)


def configure(arena, scene):
    rng = arena.np_random
    if scene is not None:
        arena.start_pos, arena.goal_pos = (np.asarray(scene[key], float) for key in ("start", "goal"))
        arena.static_nfz = [list(circle) for circle in scene["static_circles"]]
        arena.static_threats, arena.dyn_threat_list = [], []
        arena.dyn_obs_list = [patrol(np.array(row[:2]), np.array(row[2:4]), *row[4:])
                              for row in scene.get("moving_circles", [])]
    else:
        for _ in range(100_000):
            pair = rng.uniform(2000, World.MAP_SIZE - 2000, (2, 2))
            if np.linalg.norm(pair[1] - pair[0]) >= 20_000:
                break
        else:
            raise RuntimeError("未能抽取满足间距的起终点")
        arena.start_pos, arena.goal_pos = pair
        cells = list(product(range(3), repeat=2))
        rng.shuffle(cells)
        arena.static_nfz = place_zones(rng, pair, cells[:4], 2000.)
        arena.static_threats = place_zones(rng, pair, cells[4:6], 3000.)
        arena.dyn_obs_list = [crossing(rng, *pair, soft=False)]
        arena.dyn_threat_list = [crossing(rng, *pair, soft=True)]
    arena.phase = rng.uniform(0., 2 * np.pi, 2)


def advance(patrols, t):
    for obj in patrols:
        a, b = obj["start"], obj["end"]
        period = np.linalg.norm(b - a) / obj["speed"] / World.DT
        if period > 0:
            part = (t % (period * 2)) / period
            origin, destination = (a, b) if part <= 1 else (b, a)
            obj["pos"] = origin + (part if part <= 1 else part - 1) * (destination - origin)
