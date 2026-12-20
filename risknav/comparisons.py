"""Paired map-level analysis of the archived fixed-policy experiment."""

import argparse
from collections import Counter
import json
import math
from pathlib import Path

import numpy as np

from .experiment import save_json, sha256


ROOT = Path(__file__).resolve().parents[1]
REFERENCE = ROOT / "docs/results/quality-v2/episodes.json"
PAIR = ("ppo", "ppo_filter")


def index(rows):
    result = {}
    for row in rows:
        key = (row["controller"], row["mode"], row["training_seed"], row["eval_seed"])
        if key in result:
            raise ValueError(f"重复回合：{key}")
        result[key] = row
    return result


def paired_statistics(rows, mode):
    evaluated = index([r for r in rows if r["mode"] == mode and r["controller"] in PAIR])
    seeds = sorted({k[2] for k in evaluated})
    maps = sorted({k[3] for k in evaluated})
    if not maps or len(evaluated) != 2 * len(maps) * len(seeds):
        raise ValueError("未形成完整的地图、模型、控制器配对")
    outcomes = Counter()
    changes = []
    for scene in maps:
        delta = []
        for seed in seeds:
            a, b = [evaluated[name, mode, seed, scene] for name in PAIR]
            outcomes[a["reason"] + " -> " + b["reason"]] += 1
            delta.append(b["success"] - a["success"])
        changes.append(delta)
    # Resample maps, carrying all training seeds and both controls together.
    differences = np.array(changes)
    rng = np.random.default_rng(20261220)
    map_average = differences.mean(axis=1)
    replicates = rng.choice(map_average, size=(10000, len(maps))).mean(axis=1)
    return dict(mode=mode, maps=len(maps), pairs=differences.size, training_seeds=seeds,
                transitions=dict(sorted(outcomes.items())),
                rescued=int((differences > 0).sum()), regressed=int((differences < 0).sum()),
                unchanged=int((differences == 0).sum()), difference=float(differences.mean()),
                per_model_difference=differences.mean(axis=0).tolist(),
                ci95=np.quantile(replicates, [.025, .975]).tolist(),
                method="paired map bootstrap, 10000 draws, seed 20261220, conditional on the fixed trained policies")


def verify_episodes(archived, fresh):
    before, after = index(archived), index(fresh)
    if not before or before.keys() != after.keys():
        raise ValueError("复算回合的键与归档不符")
    diffs = {}
    for key, old in before.items():
        new = after[key]
        if old.keys() != new.keys():
            raise ValueError(f"字段不一致：{key}")
        for field, value in old.items():
            if field == "controller_seconds" or value == new[field]:
                continue
            if type(value) is float and math.isclose(value, new[field], rel_tol=0, abs_tol=1e-9):
                diffs.setdefault(field, []).append(abs(value - new[field]))
            else:
                raise ValueError(f"回合不一致：{key} / {field}")
    return dict(matched_episodes=len(before), ignored=["controller_seconds"], absolute_tolerance=1e-9,
                floating_differences={field: dict(count=len(deltas), maximum=max(deltas))
                                      for field, deltas in diffs.items()})


def make_cases(rows, output):
    import tempfile
    from .service import PlanningApp
    lookup = index(rows)
    cases = []
    with tempfile.TemporaryDirectory() as folder:
        app = PlanningApp(data_root=folder, model_root=ROOT/"models")
        for scene, seed in [(40005, 0), (40005, 1), (40025, 2)]:
            specs = [dict(controller=c, mode="baseline", training_seed=seed) for c in PAIR]
            result = app.simulate(dict(seed=scene, controllers=specs), compare=True)
            for run in result["runs"]:
                orig = lookup[run["metrics"]["controller"], "baseline", seed, scene]
                verify_episodes([orig], [{k: run["metrics"][k] for k in orig}])
            cases.append(dict(kind="comparison", request=result["request"], runs=result["runs"]))
    (output / "paired-cases.json").write_text(
        json.dumps(cases, ensure_ascii=False, allow_nan=False, separators=(",", ":")), encoding="utf-8")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--recheck", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=ROOT/"docs/results/paired")
    parser.add_argument("--cases", action="store_true")
    args = parser.parse_args()
    args.output.mkdir(exist_ok=True, parents=True)
    archived = json.loads(REFERENCE.read_text(encoding="utf-8"))
    fresh = json.loads((args.recheck/"episodes.json").read_text(encoding="utf-8"))
    analysis = dict(reference_sha256=sha256(REFERENCE), verification=verify_episodes(archived, fresh),
                    estimates=[paired_statistics(archived, mode) for mode in ("baseline", "risk")])
    save_json(args.output/"analysis.json", analysis)
    print(json.dumps(analysis, ensure_ascii=False))
    if args.cases:
        make_cases(archived, args.output)


if __name__ == "__main__":
    main()
