"""Check SB3 determinism against the actual exported JavaScript actor."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess

import torch
import numpy as np
from stable_baselines3 import PPO

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
CFG = json.loads((HERE / "config.json").read_bytes())
TARGET = ROOT / "models/live" / CFG["version"]


def verify(entry):
    folder = TARGET / entry["subdir"]
    policy, actor = folder / "policy.zip", folder / "actor.json"
    for file, key in ((policy, "policySha256"), (actor, "actorSha256")):
        if key in entry and hashlib.sha256(file.read_bytes()).hexdigest() != entry[key]:
            raise ValueError("Checksum mismatch: " + file.name)
    modes = ["--guided"] if entry.get("guided") else []
    channels = 72
    if entry.get("ahead"):
        modes = ["--ahead"]
        channels += json.loads((HERE / "ahead.json").read_bytes())["extra"]
    samples = json.loads(subprocess.check_output(["node", str(HERE / "parity.mjs"), str(actor), *modes]))
    obs, recorded = [np.array(x, dtype=np.float32) for x in zip(*samples)]
    if len(samples) < 500 or obs.shape[1] != channels or recorded.shape[1] != 3:
        raise ValueError("Incomplete observation sample")
    model = PPO.load(policy, device="cpu")
    if model.num_timesteps != json.loads(actor.read_bytes())["steps"]:
        raise ValueError("Wrong checkpoint")
    actual = model.predict(obs, deterministic=True)[0]
    err = np.abs(actual-recorded)
    max_error = float(err.max())
    if not np.isfinite(err).all() or max_error > 1e-5:
        raise AssertionError(f'{folder.name} actor mismatch: {max_error}')
    print(entry["subdir"], obs.shape, max_error, flush=True)
    return dict(subdir=entry["subdir"], steps=model.num_timesteps, observations=len(samples),
                max_error=max_error, mean_error=float(err.mean()))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--smoke", action="store_true")
    parser.add_argument("--study", choices=["dense", "subgoal", "local", "ahead"])
    args = parser.parse_args()
    torch.set_num_threads(2)
    if args.smoke:
        verify({"subdir": "ppo-117"})
    elif args.study == "ahead":
        out = ROOT / "reports/fpv/ahead"
        selection = json.loads((out / "selection.json").read_bytes())["selected"]
        rows = [verify(dict(subdir=f"ahead/ppo-{item['seed']}", actorSha256=item["sha256"],
                            policySha256=item["policySha256"], ahead=True)) for item in selection]
        (out / "parity.json").write_text(json.dumps(rows, indent=2)+"\n", encoding="ascii")
    elif args.study:
        out = ROOT / "reports/fpv" / args.study
        meta = json.loads((out / "models.json").read_bytes())
        rows = [verify(dict(subdir=f"{args.study}/ppo-{item['seed']}", actorSha256=item["sha256"], guided=True))
                for item in meta]
        (out / "parity.json").write_text(json.dumps(rows, indent=2)+"\n", encoding="ascii")
    else:
        plan = json.loads((TARGET / "selection.json").read_bytes())
        rows = [verify(entry) for entry in plan["candidates"]]
        (ROOT / "reports/fpv/parity.json").write_text(json.dumps(rows, indent=2)+"\n", encoding="ascii")
