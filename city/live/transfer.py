"""Additional pilot: train, validate and checkpoint a separate dense adaptation."""
import json
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time

import torch
from stable_baselines3 import PPO
from stable_baselines3.common.callbacks import BaseCallback
from train import BrowserVec, export, CFG

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BASE = ROOT / "models/live" / CFG["version"]
PLAN = json.loads((BASE / "selection.json").read_bytes())
LOCAL = "--local" in sys.argv
GUIDED = "--subgoal" in sys.argv
STUDY = "local" if LOCAL else "subgoal" if GUIDED else "dense"
OPT = json.loads((HERE / ("transfer.json" if STUDY == "dense" else STUDY+".json")).read_bytes())


class Adaptation(BaseCallback):
    def __init__(self, item, folder):
        super().__init__()
        self.item, self.folder = item, folder
        self.file = folder / "training.json"
        self.rows = json.loads(self.file.read_bytes()) if self.file.exists() else []
        self.best = max((r["score"] for r in self.rows if r["additional_steps"]), default=-1e9)
        self.start = time.perf_counter()
        self.elapsed = self.rows[-1]["seconds"] if self.rows else 0

    def _on_step(self):
        return True

    def record(self):
        n = self.model.num_timesteps - self.item["steps"]
        if self.rows and n == self.rows[-1]["additional_steps"]:
            return
        path = self.folder / "current.json"
        export(self.model, path, self.item["seed"], False)
        cmd = ["node", str(HERE / "transfer.mjs"), "--validate", str(path)]
        if LOCAL:
            cmd = ["node", str(HERE / "local-validate.mjs"), str(path)]
        out = subprocess.check_output(cmd + (["--subgoal"] if GUIDED else []))
        row = json.loads(out)
        row.update(additional_steps=n, seconds=round(self.elapsed+time.perf_counter()-self.start, 3),
                   source_sha256=self.item["actorSha256"])
        if GUIDED or LOCAL:
            row["optimizer"] = {k: round(float(v), 7) for k, v in self.model.logger.name_to_value.items()
                                if k in ("train/approx_kl", "train/clip_fraction", "train/entropy_loss",
                                         "train/value_loss", "train/explained_variance", "train/std")}
        print(self.item["seed"], n, row["arrived"], row["collision"], row["timeout"], row["score"], flush=True)
        if n:
            self.model.save(self.folder / "latest.tmp.zip")
            os.replace(self.folder / "latest.tmp.zip", self.folder / "resume.zip")
            if row["score"] > self.best:
                self.best = row["score"]
                shutil.copyfile(self.folder / "resume.zip", self.folder / "policy.zip")
                shutil.copyfile(path, self.folder / "actor.json")
        self.rows.append(row)
        tmp = self.file.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.rows, indent=2)+"\n", encoding="ascii")
        os.replace(tmp, self.file)

    def _on_rollout_start(self):
        if (self.model.num_timesteps-self.item["steps"]) % OPT["interval"] == 0:
            self.record()

    def _on_training_end(self):
        self.record()


def adapt(item):
    seed = item["seed"]
    folder = BASE / STUDY / f"ppo-{seed}"
    folder.mkdir(parents=True, exist_ok=True)
    cb = Adaptation(item, folder)
    done = cb.rows[-1]["additional_steps"] if cb.rows else 0
    if done == OPT["budget"]:
        return
    env = BrowserVec((OPT["seed_offset"] if LOCAL else 2_000_000 if GUIDED else 1_000_000)+seed+done, False)
    env.phase = 7 if LOCAL else 6 if GUIDED else 5
    try:
        path = folder / "resume.zip" if done else BASE / item["subdir"] / "policy.zip"
        if not done:
            assert hashlib.sha256(path.read_bytes()).hexdigest() == item["policySha256"]
        model = PPO.load(path, env=env, device="cpu", learning_rate=OPT["learning_rate"],
                         ent_coef=OPT["entropy"])
        if LOCAL:
            model.gamma = model.rollout_buffer.gamma = OPT["gamma"]
            if not done:
                with torch.no_grad():
                    model.policy.log_std.fill_(OPT["log_std"])
                model.policy.optimizer.state.clear()
        assert model.num_timesteps == item["steps"]+done
        model.learn(total_timesteps=OPT["budget"]-done, reset_num_timesteps=False, callback=cb)
    finally:
        env.close()


if __name__ == "__main__":
    torch.set_num_threads(2)
    for entry in PLAN["selected"]:
        if entry["family"] == "ppo":
            if GUIDED or LOCAL:
                subdir = f"{OPT.get('source', 'dense')}/ppo-{entry['seed']}"
                parent = BASE / subdir
                actor = (parent / "actor.json").read_bytes()
                record = json.loads((parent / "training.json").read_bytes())
                assert record[-1]["additional_steps"] == json.loads((HERE / "transfer.json").read_bytes())["budget"]
                entry = dict(seed=entry["seed"], subdir=subdir, steps=json.loads(actor)["steps"],
                             actorSha256=hashlib.sha256(actor).hexdigest(),
                             policySha256=hashlib.sha256((parent / "policy.zip").read_bytes()).hexdigest())
            adapt(entry)
