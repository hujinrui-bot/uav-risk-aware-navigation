"""Goal-conditioned PPO with the very same JS environment used by the UI."""
from argparse import ArgumentParser
from collections import deque
import json
import os
from pathlib import Path
import shutil
import subprocess
import time

from gymnasium import spaces
import numpy as np
from stable_baselines3 import PPO
from stable_baselines3.common.callbacks import BaseCallback
from stable_baselines3.common.vec_env import VecEnv
import torch

BASE = Path(__file__).resolve().parent
ROOT = BASE.parents[1]
CFG = json.loads((BASE / "config.json").read_text(encoding="utf-8"))
HP = CFG["train"]
OBS = 72


class BrowserVec(VecEnv):
    """One bulk write/read per policy tick; no drawing or recorded observations."""

    def __init__(self, seed, blind, *, worker="rollouts.mjs", channels=OBS):
        n = HP["envs"]
        self.channels = channels
        self.child = subprocess.Popen(
            ["node", str(BASE / worker), str(n), str(seed), "blind" if blind else "full"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, bufsize=1 << 20)
        self.request = np.zeros(2+n*3, dtype="<f4")
        self.recent = deque(maxlen=1024)
        self.phase = 0
        self.extended = False
        super().__init__(n, spaces.Box(-np.inf, np.inf, (channels,), np.float32),
                         spaces.Box(-1., 1., (3,), np.float32))

    def close(self):
        if self.child.poll() is None:
            self.child.stdin.close()
            self.child.wait(timeout=20)
        self.child.stdout.close()

    def _exchange(self, initialize=0):
        self.request[:2] = (self.phase, initialize)
        self.child.stdin.write(self.request.tobytes())
        self.child.stdin.flush()
        size = self.num_envs * (self.channels+6) * 4
        buf = self.child.stdout.read(size)
        if len(buf) != size:
            raise RuntimeError("JS environment exited early")
        data = np.frombuffer(buf, dtype="<f4").reshape(self.num_envs, self.channels+6)
        if not np.isfinite(data).all():
            raise RuntimeError("Non-finite observation")
        return data

    def reset(self):
        return self._exchange(1)[:, :self.channels].copy()

    def step_async(self, actions):
        self.request[2:] = actions.reshape(-1)

    def step_wait(self):
        data = self._exchange()
        done = data[:, self.channels+1] > 0
        infos = [{} for _ in range(self.num_envs)]
        for i in np.where(done)[0]:
            code, ret, length, near, switched = map(float, data[i, self.channels+1:])
            self.recent.append([code == 1, code == 2, code == 3, ret, length, near, switched])
            infos[i]["episode"] = dict(r=ret, l=int(length))
        return data[:, :self.channels].copy(), data[:, self.channels].copy(), done, infos

    def get_attr(self, attr_name, indices=None):
        if attr_name == "render_mode":
            return [None] * self.num_envs
        raise AttributeError(attr_name)

    def set_attr(self, attr_name, value, indices=None):
        raise AttributeError(attr_name)

    def env_method(self, method_name, *args, **kwargs):
        raise NotImplementedError(method_name)

    def env_is_wrapped(self, wrapper_class, indices=None):
        return [False] * self.num_envs


def export(model, target, seed, blind):
    layers = []
    for layer in [*model.policy.mlp_extractor.policy_net, model.policy.action_net]:
        if isinstance(layer, torch.nn.Linear):
            layers.append(dict(w=layer.weight.detach().numpy().astype(float).round(8).tolist(),
                               b=layer.bias.detach().numpy().astype(float).round(8).tolist()))
        elif not isinstance(layer, torch.nn.Tanh):
            raise ValueError("Only tanh actor layers are supported")
    net = dict(version=CFG["version"], seed=seed, noHistory=blind,
               steps=model.num_timesteps, layers=layers)
    target.write_text(json.dumps(net, separators=(",", ":"))+"\n", encoding="ascii")


class Evidence(BaseCallback):
    def __init__(self, vec, seed, blind, output, resume, interval):
        super().__init__()
        self.vec, self.seed, self.blind = vec, seed, blind
        self.output = output
        self.path = output / "training.json"
        self.interval = interval
        self.rows = json.loads(self.path.read_bytes()) if resume and self.path.exists() else []
        self.best = max((row["validation"]["score"] for row in self.rows if row["steps"]), default=-np.inf)
        self.start = time.perf_counter()
        self.previous_time = self.rows[-1]["elapsed_s"] if self.rows else 0

    def _on_step(self):
        return True

    def log(self):
        n = self.model.num_timesteps
        if self.rows and self.rows[-1]["steps"] == n:
            return
        path = self.output / "last.json"
        export(self.model, path, self.seed, self.blind)
        val = json.loads(subprocess.check_output(["node", str(BASE / "validate.mjs"), str(path)]))
        row = dict(steps=n, phase=self.vec.phase,
                   elapsed_s=round(time.perf_counter()-self.start+self.previous_time, 3), validation=val)
        if self.vec.recent:
            row["train_tail"] = dict(zip(["arrive", "hit", "timeout", "return", "length", "min_free", "switch"],
                                         np.mean(self.vec.recent, axis=0).round(5).tolist()))
            row["optimizer"] = {k: round(float(v), 6) for k, v in self.model.logger.name_to_value.items()
                                if k in ("train/approx_kl", "train/clip_fraction", "train/entropy_loss",
                                         "train/value_loss", "train/explained_variance", "train/std")}
        print(self.output.name, n, "phase", self.vec.phase, "val", val, row.get("train_tail", {}), flush=True)
        if n > 0:
            self.model.save(self.output / "resume.tmp.zip")
            os.replace(self.output / "resume.tmp.zip", self.output / "resume.zip")
            if val["score"] > self.best:
                self.best = val["score"]
                shutil.copyfile(self.output / "resume.zip", self.output / "policy.zip")
                shutil.copyfile(path, self.output / "actor.json")
        self.rows.append(row)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.rows, indent=2)+"\n", encoding="utf-8")
        os.replace(tmp, self.path)

    def _on_rollout_start(self):
        n = self.model.num_timesteps
        if n % self.interval == 0:
            self.log()
        self.vec.phase = 4 if self.vec.extended else sum(n >= value for value in HP["stage_steps"]) - 1

    def _on_training_end(self):
        self.log()


def train(args):
    torch.set_num_threads(2)
    name = ("blind" if args.blind else "ppo") + "-" + str(args.seed)
    root = ROOT / ("runs/pilot" if args.pilot else "models/live") / CFG["version"] / name
    base = root
    if args.encounter:
        root = root.parent / "encounter" / name
        if args.pilot or not (base / "resume.zip").exists():
            raise ValueError("Run the main curriculum first")
    root.mkdir(exist_ok=True, parents=True)
    if (root / "resume.zip").exists() and not args.resume:
        raise RuntimeError("Checkpoint exists. Use --resume or a new seed.")
    rng_seed = args.seed
    if args.resume or args.encounter:
        history = json.loads(((root if args.resume else base) / "training.json").read_bytes())
        rng_seed += history[-1]["steps"]
    vec = BrowserVec(rng_seed, args.blind)
    try:
        if args.resume or args.encounter:
            source = root if args.resume else base
            custom = {}
            if args.encounter:
                vec.extended = True
                custom = dict(learning_rate=CFG["encounter"]["lr"], ent_coef=CFG["encounter"]["entropy"])
            model = PPO.load(source / "resume.zip", env=vec, device="cpu", **custom)
            vec.phase = 4 if vec.extended else sum(model.num_timesteps >= n for n in HP["stage_steps"]) - 1
        else:
            model = PPO("MlpPolicy", vec, seed=args.seed, device="cpu", n_steps=HP["rollout"],
                        batch_size=HP["batch"], n_epochs=HP["epochs"], learning_rate=HP["lr"],
                        gamma=HP["gamma"], gae_lambda=HP["gae"], target_kl=HP["max_kl"],
                        clip_range=HP["clip"], ent_coef=HP["entropy"],
                        policy_kwargs=dict(net_arch=HP["layers"], log_std_init=HP["initial_log_std"]))
        interval = 32768 if args.pilot else HP["validation_interval"]
        if args.encounter:
            interval = CFG["encounter"]["validation_interval"]
        cb = Evidence(vec, args.seed, args.blind, root, args.resume, interval)
        remaining = args.steps - model.num_timesteps
        if remaining > 0:
            model.learn(total_timesteps=remaining, callback=cb, reset_num_timesteps=not (args.resume or args.encounter))
    finally:
        vec.close()


if __name__ == "__main__":
    parser = ArgumentParser()
    parser.add_argument("--seed", type=int, default=117)
    parser.add_argument("--steps", type=int)
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--blind", action="store_true")
    parser.add_argument("--pilot", action="store_true")
    parser.add_argument("--encounter", action="store_true")
    args = parser.parse_args()
    if args.steps is None:
        args.steps = HP["budget"] + (CFG["encounter"]["extra_steps"] if args.encounter else 0)
    train(args)
