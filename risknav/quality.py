"""Second-stage controller comparisons and complete dynamic replay traces."""

import argparse
from dataclasses import asdict, replace
import json
from pathlib import Path
import time

import numpy as np

from .environment import RiskNavEnv
from .experiment import new_directory, provenance, save_csv, save_json, sha256
from .guidance import GuidanceConfig, RouteController
from .safety import SafetyFilter


LABELS = {"goal": "目标直指", "route": "全局路线跟踪", "route_mpc": "路线引导预测控制",
          "ppo": "原学习策略", "ppo_filter": "原安全过滤", "ppo_guided": "学习策略加路线引导"}


def frame(env, proposed=0., executed=0., intervened=False):
    base = env.unwrapped
    return dict(step=env.episode_steps, x=float(base.pos[0]), y=float(base.pos[1]), yaw=float(base.yaw),
        proposed=float(proposed), executed=float(executed), intervened=bool(intervened),
        clearance=env.minimum_clearance,
        obstacles=[dict(key=obj.key, x=float(obj.position[0]), y=float(obj.position[1]),
                        radius=float(obj.radius), kind=obj.kind)
                   for obj in env.tracker.obstacles(base)])


def goal_action(base, target=None):
    target = base.goal_pos if target is None else target
    bearing = np.arctan2(target[1]-base.pos[1], target[0]-base.pos[0])
    error = (bearing-base.yaw+np.pi) % (2*np.pi)-np.pi
    return float(np.clip(error/(base.cfg.MAX_YAW_RATE*base.cfg.DT), -1, 1))


def episode(controller, seed, model=None, normalizer=None, mode="baseline", training_seed=-1, capture=False,
            custom_map=None):
    env = RiskNavEnv(observation_mode=mode)
    observation, _ = env.reset(seed=seed, options={"scene": custom_map} if custom_map else None)
    base, cfg = env.unwrapped, env.unwrapped.cfg
    guidance = RouteController(replace(GuidanceConfig(), policy_weight=0.) if controller == "route_mpc" else None)
    if controller in ("route", "route_mpc", "ppo_guided"):
        guidance.reset(base.pos, base.goal_pos, env.tracker.obstacles(base), cfg.MAP_SIZE)
    safety = SafetyFilter()
    frames = [frame(env)] if capture else []
    scene = dict(map_size=cfg.MAP_SIZE, start=base.pos.tolist(), goal=base.goal_pos.tolist())
    infeasible = 0
    started = time.perf_counter()
    while True:
        if controller.startswith("ppo"):
            action, _ = model.predict(normalizer.normalize_obs(observation), deterministic=True)
            proposed = float(action[0])
        else:
            proposed = goal_action(base)
        executed = proposed
        intervened = False
        if controller == "route":
            target = guidance.targets(base.pos[None])[0][0]
            executed = goal_action(base, target)
        elif controller in ("route_mpc", "ppo_guided", "ppo_filter"):
            filter_object = safety if controller == "ppo_filter" else guidance
            decision = filter_object.select(base.pos, base.yaw, env.tracker.obstacles(base), proposed,
                map_size=cfg.MAP_SIZE, speed=cfg.UAV_SPEED, dt=cfg.DT, max_yaw_rate=cfg.MAX_YAW_RATE)
            executed = float(decision.action[0])
            intervened = decision.intervened
            infeasible += int(not decision.feasible)
        env.interventions += int(intervened)
        env.infeasible_steps = infeasible
        observation, _, terminated, truncated, info = env.step(np.array([executed], dtype=np.float32))
        if capture:
            frames.append(frame(env, proposed, executed, intervened))
        if terminated or truncated:
            record = dict(controller=controller, mode=mode, training_seed=training_seed, eval_seed=seed,
                          route_unavailable=bool(guidance.no_route) if controller in ("route", "route_mpc", "ppo_guided") else None,
                          controller_seconds=time.perf_counter()-started, **info["risknav"])
            replay = dict(label=LABELS[controller] + ("（风险状态）" if mode == "risk" else ""),
                controller=controller, mode=mode, seed=seed, training_seed=training_seed,
                reason=record["reason"], success=record["success"], frames=frames, **scene)
            env.close()
            return record, replay


def summary(rows):
    groups = []
    keys = sorted({(row["controller"], row["mode"]) for row in rows})
    for controller, mode in keys:
        subset = [row for row in rows if row["controller"] == controller and row["mode"] == mode]
        seeds = sorted({row["training_seed"] for row in subset})
        rates = {}
        for key in ("success", "obstacle_collision", "timeout", "boundary_collision", "intervention_rate"):
            per_seed = [float(np.mean([row[key] for row in subset if row["training_seed"] == seed])) for seed in seeds]
            rates[key] = dict(mean=float(np.mean(per_seed)), std=float(np.std(per_seed, ddof=1)) if len(per_seed)>1 else None)
        groups.append(dict(label=LABELS[controller] + ("（风险状态）" if mode == "risk" else ""),
            controller=controller, mode=mode, n=len(subset), training_seeds=seeds,
            success=sum(row["success"] for row in subset), collision=sum(row["obstacle_collision"] for row in subset),
            timeout=sum(row["timeout"] for row in subset), boundary=sum(row["boundary_collision"] for row in subset),
            mean_intervention_rate=rates["intervention_rate"]["mean"], statistics=rates))
    return groups


def evaluation_seeds(phase, requested_start, count):
    if phase not in ("development", "confirmatory") or type(count) is not int or count < 1:
        raise ValueError("Invalid evaluation phase or count")
    start = requested_start if requested_start is not None else (20000 if phase == "development" else 40000)
    if type(start) is not int or start < 0:
        raise ValueError("Invalid evaluation start")
    return list(range(start, start + count))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--training-root", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--phase", choices=("development", "confirmatory"), required=True)
    parser.add_argument("--eval-start", type=int, default=None)
    parser.add_argument("--episodes", type=int, default=40)
    parser.add_argument("--seeds", nargs="+", type=int, default=[0, 1, 2])
    parser.add_argument("--modes", nargs="+", choices=("baseline", "risk"), default=["baseline", "risk"])
    parser.add_argument("--controllers", nargs="+", choices=list(LABELS), default=list(LABELS))
    args = parser.parse_args()
    seeds = evaluation_seeds(args.phase, args.eval_start, args.episodes)
    if set(args.seeds) & set(seeds):
        parser.error("Evaluation seeds and episode count are invalid")
    import torch
    from stable_baselines3 import PPO
    from stable_baselines3.common.vec_env import DummyVecEnv, VecNormalize
    torch.set_num_threads(1)
    output = new_directory(args.out)
    protocol = dict(phase=args.phase, evaluation_seeds=seeds,
        training_seeds=args.seeds, controllers=args.controllers, modes=args.modes,
        guidance=asdict(GuidanceConfig()), source=provenance(), checkpoints=[],
        sensing="Exact current geometry; A* methods additionally use the full static hard-obstacle map",
        selection="Final fixed-budget policy, no evaluation-based checkpoint selection")
    save_json(output/"protocol.json", protocol)
    rows, replays = [], []
    learned = [name for name in args.controllers if name.startswith("ppo")]
    for name in args.controllers:
        if name in learned:
            continue
        for index, seed in enumerate(protocol["evaluation_seeds"]):
            row, replay = episode(name, seed, capture=index == 0)
            rows.append(row)
            if index == 0:
                replays.append(replay)
        print(name, "success",sum(row["success"] for row in rows if row["controller"]==name), "/",args.episodes, flush=True)
    for mode in args.modes if learned else []:
        for training_seed in args.seeds:
            run = args.training_root/f"{mode}-seed{training_seed}"
            configuration = json.loads((run/"config.json").read_text(encoding="utf-8"))
            if sha256(run/"policy.zip") != configuration["checkpoint_sha256"]:
                raise ValueError("Policy checksum mismatch")
            if sha256(run/"vecnormalize.pkl") != configuration["normalization_sha256"]:
                raise ValueError("Normalization checksum mismatch")
            protocol["checkpoints"].append(dict(mode=mode, training_seed=training_seed,
                actual_timesteps=configuration["actual_timesteps"],
                policy_sha256=configuration["checkpoint_sha256"], normalization_sha256=configuration["normalization_sha256"]))
            vector = VecNormalize.load(run/"vecnormalize.pkl", DummyVecEnv([lambda: RiskNavEnv(observation_mode=mode)]))
            vector.training=False
            vector.norm_reward=False
            model = PPO.load(run/"policy.zip", device="cpu")
            for name in learned:
                for index, seed in enumerate(protocol["evaluation_seeds"]):
                    row, replay = episode(name, seed, model, vector, mode, training_seed,
                                          capture=training_seed==args.seeds[0] and index==0)
                    rows.append(row)
                    if replay["frames"]:
                        replays.append(replay)
                subset=[row for row in rows if row["mode"]==mode and row["training_seed"]==training_seed and row["controller"]==name]
                print(mode,training_seed,name,"success",sum(row["success"] for row in subset),"/",args.episodes,flush=True)
            vector.close()
    save_json(output/"protocol.json", protocol)
    save_json(output/"episodes.json", rows)
    save_csv(output/"episodes.csv", rows)
    groups = summary(rows)
    save_json(output/"summary.json",dict(groups=groups))
    viewer=dict(study=dict(groups=groups,phase=args.phase,protocol=protocol),replays=replays)
    save_json(output/"viewer.json",viewer)
    print(json.dumps(dict(episodes=len(rows),groups=groups),ensure_ascii=False,indent=2),flush=True)


if __name__ == "__main__":
    main()
