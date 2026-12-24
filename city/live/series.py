"""Run the preregistered seeds, skipping completed jobs and resuming interruptions."""
from pathlib import Path
import argparse
import json
import subprocess
import sys

HERE = Path(__file__).resolve().parent
CFG = json.loads((HERE / "config.json").read_bytes())


def series(steps, encounter):
    for family in ("ppo", "blind"):
        for seed in CFG["seeds"]:
            root = HERE.parents[1] / "models" / "live" / CFG["version"]
            cmd = [sys.executable, "-u", str(HERE / "train.py"), "--seed", str(seed), "--steps", str(steps)]
            if encounter:
                root /= "encounter"
                cmd.append("--encounter")
            root /= f"{family}-{seed}"
            if family == "blind":
                cmd.append("--blind")
            if (root / "resume.zip").exists():
                history = json.loads((root / "training.json").read_bytes())
                if history[-1]["steps"] >= steps:
                    print(f"{root.name}: {history[-1]['steps']} already complete", flush=True)
                    continue
                cmd.append("--resume")
            subprocess.run(cmd, check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--steps", type=int)
    parser.add_argument("--encounter", action="store_true")
    args = parser.parse_args()
    budget = CFG["train"]["budget"] + (CFG["encounter"]["extra_steps"] if args.encounter else 0)
    series(args.steps or budget, args.encounter)
