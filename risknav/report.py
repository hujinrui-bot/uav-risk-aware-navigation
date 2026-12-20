"""Generate reviewable figures and a Chinese results table from saved episodes."""

import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import Circle
import numpy as np

from .experiment import aggregate, save_json


def report(study_dir):
    study_dir = Path(study_dir)
    rows = json.loads((study_dir / "episodes.json").read_text(encoding="utf-8"))
    groups = aggregate(rows)
    save_json(study_dir / "summary.json", groups)
    labels = [f"{g['mode']}\n{'filter' if g['shield'] else 'raw'}" for g in groups]
    fig, axes = plt.subplots(1, 3, figsize=(13, 4), constrained_layout=True)
    for ax, key, title in zip(axes, ("success", "obstacle_collision", "boundary_collision"),
                              ("Goal success", "Hard-obstacle termination", "Boundary termination")):
        means = [100 * g["metrics"][key]["mean"] for g in groups]
        errors = [100 * (g["metrics"][key]["std"] or 0) for g in groups]
        ax.bar(labels, means, yerr=errors, capsize=5,
               color=["#64748b" if not g["shield"] else "#159280" for g in groups])
        ax.set(title=title, ylabel="Episodes (%)", ylim=(0, 110))
        ax.grid(axis="y", alpha=.2)
        ax.set_axisbelow(True)
    protocol = json.loads((study_dir / "study_config.json").read_text(encoding="utf-8"))
    budget = protocol["training_template"]["timesteps"]
    fig.suptitle(f"{budget}-step pilot: mean and sample SD across training seeds")
    fig.savefig(study_dir / "outcomes.png", dpi=160)
    plt.close(fig)
    first_seed = min(r["training_seed"] for r in rows)
    fig, axes = plt.subplots(1, 2, figsize=(12, 6), constrained_layout=True)
    for ax, mode in zip(axes, ("baseline", "risk")):
        run = study_dir / f"{mode}-seed{first_seed}"
        scene = json.loads((run / "eval-raw" / "first_scene.json").read_text(encoding="utf-8"))
        scale = 1000.
        for obstacle in scene["obstacles"]:
            hard = "nfz" in obstacle["kind"]
            ax.add_patch(Circle(np.array(obstacle["position"]) / scale, obstacle["radius"] / scale,
                                color="#d45050" if hard else "#e5ae38", alpha=.18))
        for shield, color in ((False, "#526475"), (True, "#159280")):
            name = "eval-shield" if shield else "eval-raw"
            path = np.genfromtxt(run / name / "first_trajectory.csv", delimiter=",", names=True)
            ax.plot(path["x"] / scale, path["y"] / scale, color=color,
                    label="Filter" if shield else "Raw policy")
        ax.scatter(*np.array(scene["start"]) / scale, marker="o", c="#333333", label="Start")
        ax.scatter(*np.array(scene["goal"]) / scale, marker="*", c="#159280", s=140, label="Goal")
        limit = scene["map_size"] / scale
        ax.set(xlim=(-.2, limit + .2), ylim=(-.2, limit + .2), aspect="equal", xlabel="x (km)",
               ylabel="y (km)", title=f"{mode}; training seed {first_seed}; evaluation seed {rows[0]['eval_seed']}")
        ax.grid(alpha=.15)
        ax.legend(fontsize=8)
    fig.suptitle("Paired trajectories; disks show initial positions only")
    fig.savefig(study_dir / "trajectories.png", dpi=160)
    plt.close(fig)
    lines = ["# 实测结果", "", "由逐回合结果生成；均值 ± 训练种子间样本标准差。", "",
             "| 观测 | 评估过滤 | 回合数 | 成功率 | 硬障碍终止率 | 越界率 | 超时率 | 动作干预率 | 无可行候选率 |",
             "|---|---|---:|---:|---:|---:|---:|---:|---:|"]
    for group in groups:
        def percentage(key):
            stat = group["metrics"][key]
            deviation = f" ± {100 * stat['std']:.2f}" if stat["std"] is not None else ""
            return f"{100 * stat['mean']:.2f}{deviation}%"
        lines.append(f"| {group['mode']} | {'开启' if group['shield'] else '关闭'} | {group['episodes']} | "
                     + " | ".join(percentage(key) for key in ("success", "obstacle_collision", "boundary_collision",
                                                             "timeout", "intervention_rate", "infeasible_rate")) + " |")
    lines.extend(["", "动作干预率先在每个训练种子内按总步数计算，再跨训练种子汇总。",
                  "无过滤结果衡量策略本身；有过滤结果衡量策略与几何过滤器的组合。",
                  "圆盘只标出动态对象初始位置；该轨迹图不能用于判断完整动态避障过程。", ""])
    (study_dir / "RESULTS.md").write_text("\n".join(lines), encoding="utf-8")
    return groups
