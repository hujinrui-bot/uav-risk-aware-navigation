import csv
from dataclasses import asdict, dataclass, replace
import hashlib
import importlib.metadata
import json
from pathlib import Path
import platform
import time

import numpy as np

from .environment import RiskNavEnv
from .safety import FilterConfig


ROOT = Path(__file__).resolve().parents[1]


@dataclass(frozen=True)
class TrainConfig:
    mode: str = "baseline"
    seed: int = 0
    timesteps: int = 8192
    rollout_steps: int = 512
    batch_size: int = 64
    epochs: int = 4
    threads: int = 1
    checkpoint_freq: int = 2048

    def __post_init__(self):
        if (self.mode not in ("baseline", "risk") or self.seed < 0
                or self.timesteps < 2 or self.rollout_steps < 2
                or self.timesteps % self.rollout_steps or self.batch_size < 2
                or self.rollout_steps % self.batch_size or self.epochs < 1
                or self.threads < 1 or self.checkpoint_freq < 1):
            raise ValueError("invalid training budget, seed, mode or PPO configuration")


def save_json(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n",
                          encoding="utf-8")


def save_csv(path, rows):
    if not rows:
        return
    with Path(path).open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def new_directory(path):
    path = Path(path)
    if path.exists() and any(path.iterdir()):
        raise FileExistsError(f"refusing to overwrite nonempty results: {path}")
    path.mkdir(parents=True, exist_ok=True)
    return path


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def provenance():
    sources = sorted((ROOT / "risknav").glob("*.py"))
    return {"python": platform.python_version(), "platform": platform.platform(),
            "packages": {name: importlib.metadata.version(name) for name in
                         ("stable-baselines3", "torch", "numpy", "gymnasium", "pandas", "matplotlib")},
            "source_sha256": {path.relative_to(ROOT).as_posix(): sha256(path) for path in sources}}


def validate_seed_split(training_seeds, evaluation_seeds):
    if (not training_seeds or not evaluation_seeds
            or len(set(training_seeds)) != len(training_seeds)
            or len(set(evaluation_seeds)) != len(evaluation_seeds)
            or set(training_seeds) & set(evaluation_seeds)
            or any(not isinstance(seed, int) or seed < 0 for seed in [*training_seeds, *evaluation_seeds])):
        raise ValueError("training and unique held-out evaluation seeds must be disjoint")


def train(output, config):
    import torch
    from stable_baselines3 import PPO
    from stable_baselines3.common.callbacks import BaseCallback, CallbackList, CheckpointCallback
    from stable_baselines3.common.monitor import Monitor
    from stable_baselines3.common.vec_env import DummyVecEnv, VecNormalize

    output = new_directory(output)
    torch.set_num_threads(config.threads)
    torch.use_deterministic_algorithms(True)
    env = RiskNavEnv(observation_mode=config.mode)
    vector = VecNormalize(DummyVecEnv([lambda: Monitor(env)]), norm_obs=True, norm_reward=False,
                          clip_obs=10.)
    environment_config = {key: getattr(env.unwrapped.cfg, key) for key in dir(env.unwrapped.cfg)
                          if key.isupper()}
    metadata = {"training": asdict(config), "algorithm": "stable_baselines3.PPO",
                "observation_dim": env.observation_space.shape[0],
                "filter_during_training": False, "environment": environment_config,
                "ppo": {"learning_rate": 3e-4, "gamma": .99, "gae_lambda": .95,
                        "clip_range": .2, "ent_coef": 0., "vf_coef": .5,
                        "max_grad_norm": .5, "net_arch": {"pi": [64, 64], "vf": [64, 64]}},
                "normalization": {"norm_obs": True, "norm_reward": False, "clip_obs": 10.},
                "provenance": provenance(), "status": "running"}
    save_json(output / "config.json", metadata)
    started = time.perf_counter()
    with (output / "training_episodes.jsonl").open("w", encoding="utf-8") as handle:
        class EpisodeCallback(BaseCallback):
            episode_index = 0

            def record(self, record):
                row = dict(mode=config.mode, training_seed=config.seed, shield=False,
                           episode=self.episode_index, **record)
                handle.write(json.dumps(row, allow_nan=False) + "\n")
                handle.flush()
                self.episode_index += 1

            def _on_step(self):
                for info, done in zip(self.locals["infos"], self.locals["dones"]):
                    if done:
                        self.record(info["risknav"])
                return True

        logger = EpisodeCallback()
        checkpoints = CheckpointCallback(config.checkpoint_freq, str(output / "checkpoints"),
                                         name_prefix="policy", save_vecnormalize=True)
        model = PPO("MlpPolicy", vector, seed=config.seed, device="cpu", verbose=0,
                    n_steps=config.rollout_steps, batch_size=config.batch_size,
                    n_epochs=config.epochs, policy_kwargs={"net_arch": metadata["ppo"]["net_arch"]},
                    **{k: v for k, v in metadata["ppo"].items() if k != "net_arch"})
        model.learn(total_timesteps=config.timesteps, callback=CallbackList([logger, checkpoints]))
        if env.episode_steps:
            logger.record(env.episode_record(completed=False))
        model.save(output / "policy.zip")
        vector.save(output / "vecnormalize.pkl")
        metadata.update(status="complete", actual_timesteps=model.num_timesteps,
                        train_seconds=time.perf_counter() - started,
                        policy_parameters=sum(p.numel() for p in model.policy.parameters()),
                        episode_records=logger.episode_index,
                        checkpoint_sha256=sha256(output / "policy.zip"),
                        normalization_sha256=sha256(output / "vecnormalize.pkl"))
        save_json(output / "config.json", metadata)
    vector.close()
    print(f"训练完成: {config.mode}, seed={config.seed}, steps={model.num_timesteps}, "
          f"seconds={metadata['train_seconds']:.1f}", flush=True)
    return metadata


def evaluate(run, output, evaluation_seeds, shield=False, filter_config=None):
    import torch
    from stable_baselines3 import PPO
    from stable_baselines3.common.vec_env import DummyVecEnv, VecNormalize

    run = Path(run)
    config = json.loads((run / "config.json").read_text(encoding="utf-8"))
    training = config["training"]
    validate_seed_split([training["seed"]], evaluation_seeds)
    if config["status"] != "complete":
        raise ValueError("training has not completed")
    if (sha256(run / "policy.zip") != config["checkpoint_sha256"]
            or sha256(run / "vecnormalize.pkl") != config["normalization_sha256"]):
        raise ValueError("saved policy or normalization checksum mismatch")
    output = new_directory(output)
    torch.set_num_threads(training["threads"])
    filter_config = filter_config or FilterConfig()
    env = RiskNavEnv(observation_mode=training["mode"],
                     filter_config=filter_config if shield else None)
    vector = VecNormalize.load(run / "vecnormalize.pkl", DummyVecEnv([lambda: env]))
    vector.training = False
    vector.norm_reward = False
    model = PPO.load(run / "policy.zip", device="cpu")
    save_json(output / "config.json", dict(training_run=str(run.resolve()),
              evaluation_seeds=evaluation_seeds, deterministic=True, shield=shield,
              filter=asdict(filter_config) if shield else None,
              checkpoint_sha256=sha256(run / "policy.zip"),
              normalization_sha256=sha256(run / "vecnormalize.pkl"),
              normalization_frozen=True, provenance=provenance()))
    rows, trajectory, scene = [], [], None
    started = time.perf_counter()
    for index, seed in enumerate(evaluation_seeds):
        observation, _ = env.reset(seed=seed)
        if index == 0:
            scene = dict(start=env.unwrapped.pos.tolist(), goal=env.unwrapped.goal_pos.tolist(),
                         map_size=env.unwrapped.cfg.MAP_SIZE,
                         obstacles=[dict(kind=o.kind, position=o.position.tolist(), radius=o.radius)
                                    for o in env.tracker.obstacles(env.unwrapped)])
            trajectory.append(dict(step=0, x=float(env.unwrapped.pos[0]),
                                   y=float(env.unwrapped.pos[1]), proposed=None, executed=None))
        while True:
            action, _ = model.predict(vector.normalize_obs(observation), deterministic=True)
            observation, _, terminated, truncated, info = env.step(action)
            if index == 0:
                trajectory.append(dict(step=env.episode_steps, x=float(env.unwrapped.pos[0]),
                                       y=float(env.unwrapped.pos[1]), proposed=float(action[0]),
                                       executed=float(env.unwrapped.yaw_rate / env.unwrapped.cfg.MAX_YAW_RATE)))
            if terminated or truncated:
                row = dict(mode=training["mode"], training_seed=training["seed"],
                           shield=shield, eval_seed=seed, **info["risknav"])
                rows.append(row)
                break
    save_json(output / "episodes.json", rows)
    save_csv(output / "episodes.csv", rows)
    save_csv(output / "first_trajectory.csv", trajectory)
    save_json(output / "first_scene.json", scene)
    save_json(output / "summary.json", dict(groups=aggregate(rows),
              eval_seconds=time.perf_counter() - started))
    vector.close()
    print(f"评估完成: {training['mode']}, seed={training['seed']}, shield={shield}, "
          f"episodes={len(rows)}, success={sum(r['success'] for r in rows)}", flush=True)
    return rows


def aggregate(rows):
    grouped = {}
    for row in rows:
        grouped.setdefault((row["mode"], row["shield"]), {}).setdefault(row["training_seed"], []).append(row)
    summaries = []
    keys = ("success", "obstacle_collision", "boundary_collision", "timeout", "reward", "steps",
            "path_length_m", "minimum_swept_hard_clearance_m", "threat_fraction", "path_efficiency")
    for (mode, shield), seeds in sorted(grouped.items()):
        per_seed = []
        for seed, episodes in sorted(seeds.items()):
            metrics = {}
            for key in keys:
                values = [r[key] for r in episodes if r[key] is not None]
                metrics[key] = float(np.mean(values)) if values else None
            total_steps = sum(r["steps"] for r in episodes)
            metrics["intervention_rate"] = sum(r["interventions"] for r in episodes) / total_steps
            metrics["infeasible_rate"] = sum(r["infeasible_steps"] for r in episodes) / total_steps
            per_seed.append(dict(training_seed=seed, episodes=len(episodes), metrics=metrics))
        statistics = {}
        for key in (*keys, "intervention_rate", "infeasible_rate"):
            values = [s["metrics"][key] for s in per_seed if s["metrics"][key] is not None]
            statistics[key] = dict(mean=float(np.mean(values)) if values else None,
                                   std=float(np.std(values, ddof=1)) if len(values) > 1 else None,
                                   training_seeds_with_value=len(values))
        summaries.append(dict(mode=mode, shield=shield, training_seeds=len(seeds),
                              episodes=sum(len(v) for v in seeds.values()), metrics=statistics,
                              per_seed=per_seed))
    return summaries


def study(output, config, training_seeds, evaluation_seeds, filter_config=None):
    validate_seed_split(training_seeds, evaluation_seeds)
    output = new_directory(output)
    save_json(output / "study_config.json", dict(training_template=asdict(config),
              training_seeds=training_seeds, evaluation_seeds=evaluation_seeds,
              modes=["baseline", "risk"], evaluation_shield=[False, True],
              filter=asdict(filter_config or FilterConfig()),
              policy_selection="final checkpoint; no evaluation-based selection",
              provenance=provenance()))
    rows = []
    started = time.perf_counter()
    for mode in ("baseline", "risk"):
        for seed in training_seeds:
            run = output / f"{mode}-seed{seed}"
            train(run, replace(config, mode=mode, seed=seed))
            for shield in (False, True):
                rows.extend(evaluate(run, run / ("eval-shield" if shield else "eval-raw"),
                                     evaluation_seeds, shield=shield, filter_config=filter_config))
                save_json(output / "episodes.json", rows)
                save_csv(output / "episodes.csv", rows)
                save_json(output / "summary.json", aggregate(rows))
    save_json(output / "runtime.json", dict(total_seconds=time.perf_counter() - started,
              total_training_steps=len(training_seeds) * 2 * config.timesteps,
              evaluation_episodes=len(rows)))
    return rows
