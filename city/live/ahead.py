"""Train a new policy on synthetic alley maps. Never load a held-out trace."""
from argparse import ArgumentParser
from hashlib import sha256
import json
from pathlib import Path
import shutil
import subprocess
import time

import numpy as np
import torch
from stable_baselines3 import PPO
from stable_baselines3.common.callbacks import BaseCallback
from train import BrowserVec, CFG, HP, OBS, BASE, ROOT, export


PLAN = json.loads((BASE / "ahead.json").read_bytes())
MODELS = ROOT / "models/live" / CFG["version"]
SOURCES = json.loads((ROOT / "reports/fpv/local/selection.json").read_bytes())["selected"]
WORK = ROOT / "runs/fpv/ahead"


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def store(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=2)+"\n", encoding="ascii")
    tmp.replace(path)


def warm_start(env, item):
    file = MODELS / "local" / f"ppo-{item['seed']}" / "policy.zip"
    if digest(file) != item["policySha256"]:
        raise ValueError("Parent changed")
    old = PPO.load(file, device="cpu")
    model = PPO("MlpPolicy", env, learning_rate=PLAN["lr"], gamma=PLAN["gamma"],
                gae_lambda=HP["gae"], clip_range=HP["clip"], batch_size=HP["batch"],
                n_epochs=HP["epochs"], n_steps=HP["rollout"], target_kl=HP["max_kl"],
                ent_coef=PLAN["entropy"], policy_kwargs=dict(
                    net_arch=dict(pi=HP["layers"], vf=HP["layers"]), activation_fn=torch.nn.Tanh,
                    log_std_init=PLAN["log_std"]), device="cpu", seed=item["seed"])
    state = model.policy.state_dict()
    # Additional features start at zero influence. New observations do
    # not change the old deterministic policy until the first PPO update.
    for name, weight in old.policy.state_dict().items():
        if name == "log_std":
            continue
        if name.endswith("_net.0.weight") and weight.shape[1] == OBS:
            state[name].zero_()
            state[name][:, :OBS].copy_(weight)
        else:
            state[name].copy_(weight)
    model.policy.load_state_dict(state)
    model.num_timesteps = item["steps"]
    rng = np.random.default_rng(item["seed"])
    x = rng.normal(size=(64, env.channels)).astype(np.float32)
    assert np.max(np.abs(model.predict(x, deterministic=True)[0] -
                         old.predict(x[:, :OBS], deterministic=True)[0])) < 1e-5
    return model


class Record(BaseCallback):
    def __init__(self, item, work, env):
        super().__init__()
        self.item, self.work, self.env = item, work, env
        self.path = work / "training.json"
        self.rows = json.loads(self.path.read_bytes()) if self.path.exists() else []
        self.previous = self.rows[-1]["seconds"] if self.rows else 0
        self.start = time.monotonic()

    def _on_step(self):
        return True

    def _on_rollout_start(self):
        steps = self.model.num_timesteps - self.item["steps"]
        self.env.phase = int(steps >= PLAN["interval"])
        if steps % PLAN["interval"] == 0:
            self.save()

    def _on_training_end(self):
        self.save()

    def save(self):
        n = self.model.num_timesteps - self.item["steps"]
        if self.rows and self.rows[-1]["extra"] == n:
            return
        dest = self.work / str(n)
        dest.mkdir(exist_ok=True)
        actor = dest / "actor.json"
        export(self.model, actor, self.item["seed"], False)
        self.model.save(dest / "checkpoint.zip")
        data = json.loads(subprocess.check_output(["node", str(BASE / "ahead-validate.mjs"), str(actor)]))
        record = dict(extra=n, steps=self.model.num_timesteps, seconds=round(time.monotonic()-self.start+self.previous, 3),
                      validation=data, source=self.item["policySha256"], sha256=digest(actor),
                      policySha256=digest(dest / "checkpoint.zip"))
        if self.env.recent:
            record["train_tail"] = dict(zip(["arrival", "collision", "timeout", "return", "length", "minimum", "changes"],
                                            np.mean(self.env.recent, axis=0).round(5).tolist()))
        record["optimizer"] = {k: round(float(v), 7) for k, v in self.model.logger.name_to_value.items()
                               if k in ("train/approx_kl", "train/clip_fraction", "train/entropy_loss",
                                        "train/value_loss", "train/explained_variance", "train/std")}
        self.rows.append(record)
        store(self.path, self.rows)
        print("seed", self.item["seed"], "extra", n, "score", round(data["score"], 5), "guided", data["guided"]["arrived"],
              "protected", data["guard"]["arrived"], "edits", round(data["guard"]["editRate"], 4),
              "speed", data["guard"]["meanSpeed"], "elapsed", record["seconds"], flush=True)


def train(item, limit, pilot=False):
    seed = item["seed"]
    work = WORK / ("pilot" if pilot else "study") / f"ppo-{seed}"
    work.mkdir(parents=True, exist_ok=True)
    history = work / "training.json"
    last = json.loads(history.read_bytes())[-1] if history.exists() else None
    done = last["extra"] if last else 0
    if done < limit:
        env = BrowserVec(PLAN["rollout_seed"]+seed+done, False, worker="ahead-worker.mjs", channels=OBS+PLAN["extra"])
        env.phase = int(done >= PLAN["interval"])
        try:
            if done:
                path = work / str(done) / "checkpoint.zip"
                if digest(path) != last["policySha256"] or last["source"] != item["policySha256"]:
                    raise ValueError("Bad resume checkpoint")
                model = PPO.load(path, env=env, device="cpu")
                assert model.num_timesteps == item["steps"]+done
            else:
                model = warm_start(env, item)
            model.learn(total_timesteps=limit-done, reset_num_timesteps=False, callback=Record(item, work, env))
        finally:
            env.close()
    if not pilot and limit == PLAN["budget"]:
        rows = json.loads(history.read_bytes())
        assert [r["extra"] for r in rows] == list(range(0, limit+1, PLAN["interval"]))
        best = max(rows[1:], key=lambda r: r["validation"]["score"])
        model = MODELS / "ahead" / work.name
        model.mkdir(parents=True, exist_ok=True)
        for src, name, key in [("actor.json", "actor.json", "sha256"), ("checkpoint.zip", "policy.zip", "policySha256")]:
            source = work / str(best["extra"]) / src
            assert digest(source) == best[key]
            shutil.copyfile(source, model / name)
        store(model / "training.json", rows)


if __name__ == "__main__":
    args = ArgumentParser()
    args.add_argument("--seed", type=int, choices=PLAN["seeds"])
    args.add_argument("--pilot", action="store_true")
    args.add_argument("--steps", type=int)
    opts = args.parse_args()
    steps = opts.steps or PLAN["budget"]
    if steps <= 0 or steps > PLAN["budget"] or steps % (HP["envs"]*HP["rollout"]):
        args.error("step target must be a positive number of complete PPO rollouts")
    if not opts.pilot and steps % PLAN["interval"]:
        args.error("use --pilot for other budgets")
    torch.set_num_threads(2)
    for entry in SOURCES:
        if not opts.seed or entry["seed"] == opts.seed:
            train(entry, steps, opts.pilot)
