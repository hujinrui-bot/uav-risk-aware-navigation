"""Recompute the published statistics from episode CSVs and training logs."""
import argparse
import hashlib
import json
from pathlib import Path

import matplotlib as mpl
mpl.use("Agg")
from matplotlib import font_manager
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
CFG = json.loads((HERE / "config.json").read_bytes())
MODELS = ROOT / "models/live" / CFG["version"]
OUT = ROOT / "reports/fpv"
PLAN = json.loads((MODELS / "selection.json").read_bytes())
METHOD = dict(geo="几何导航", ppo="裸 PPO", guided="PPO + 引导", shield="PPO + 过滤",
              guard="PPO + 引导与过滤", blind="去历史 PPO")
SCENES = dict(tower="林地", han="汉街", plaza="环岛", tiandi="商街")
TASKS = dict(direct="远点", reverse="反向改点", cross="三次改点", tight="近障终点", encounter="交会")
LABELS = dict(building="建筑", car="停放车辆", tree="树木", lamp="路灯", traffic="行驶车辆",
              drone="动态无人机", timeout="超时", unreachable="无法规划", boundary="边界", ground="地面")
SEED = 661172
NBOOT = 10000
COLORS = ["#007760", "#0076bb", "#d35e2b"]
FONTS = {f.name for f in font_manager.fontManager.ttflist}
FONT = next((n for n in ["Microsoft YaHei", "SimHei", "Noto Sans CJK SC", "PingFang SC"] if n in FONTS), None)
if FONT:
    mpl.rcParams["font.family"] = FONT
mpl.rcParams.update({"font.size": 10, "axes.unicode_minus": False, "axes.spines.top": False,
                     "axes.spines.right": False, "axes.edgecolor": "#a8b6bc", "axes.titleweight": "semibold",
                     "axes.titlesize": 12, "text.color": "#142628", "axes.labelcolor": "#36484f",
                     "xtick.color": "#415760", "ytick.color": "#415760"})


def json_out(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False)+"\n", encoding="utf-8")


def checksum(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def training():
    entries = []
    for item in PLAN["candidates"]:
        rows = json.loads((MODELS / item["subdir"] / "training.json").read_bytes())
        for r in rows:
            val = r["validation"]
            entries.append(dict(family=item["family"], seed=item["seed"], phase=item["phase"],
                                steps=r["steps"], elapsed_s=r["elapsed_s"], score=val["score"],
                                arrived=val["arrived"]/val["episodes"], collision=val["collision"]/val["episodes"],
                                timeout=val["timeout"]/val["episodes"],
                                **{"training_"+k: v for k, v in r.get("train_tail", {}).items()},
                                **r.get("optimizer", {})))
    d = pd.DataFrame(entries)
    d.to_csv(OUT / "training.csv", index=False, lineterminator="\n")
    if not FONT:
        return
    fig, axes = plt.subplots(2, 2, figsize=(12, 7), layout="constrained", sharex=True, sharey=True)
    for col, family in enumerate(["ppo", "blind"]):
        for idx, seed in enumerate(CFG["seeds"]):
            rows = d[(d.family == family) & (d.seed == seed)].drop_duplicates("steps")
            point = next(x for x in PLAN["selected"] if x["seed"] == seed and x["family"] == family)
            for j, field in enumerate(["arrived", "collision"]):
                ax = axes[j, col]
                ax.plot(rows.steps/1e6, rows[field]*100, marker="o", markersize=3, linewidth=1.55,
                        label=f"种子 {seed}", color=COLORS[idx])
                y = rows.loc[rows.steps == point["steps"], field].iloc[0]
                ax.scatter(point["steps"]/1e6, y*100, color=COLORS[idx], marker="D", s=55,
                           linewidth=.8, edgecolor="white", zorder=3)
        for j, label in enumerate(["到达率", "碰撞率"]):
            ax = axes[j, col]
            ax.axvline(CFG["train"]["budget"]/1e6, color="#6e8c8e", linewidth=1, linestyle="--")
            ax.set_title(("完整观测" if col == 0 else "去动态历史")+"  /  "+label+" (%)", loc="left")
            ax.set_ylim(-3, 103)
            if j == 1:
                ax.set_xlabel("累计环境步数（百万）")
            ax.grid(axis="y", color="#d5dede", linewidth=.6)
        axes[0, col].legend(frameon=False, loc="lower right", ncol=3, fontsize=9)
    fig.suptitle("PPO 独立验证曲线    每点 48 回合   |   虚线：交会课程开始   |   菱形：入选检查点", fontsize=14)
    fig.savefig(OUT / "training.png", dpi=170, facecolor="white")
    plt.close(fig)


def one(d):
    ok = d[d["ok"]]
    n = len(d)
    ticks = int(d.decisions.sum())
    return dict(n=n, success=int(d.ok.sum()), arrived=d.ok.mean(), collision=d.hit.mean(),
                timeout=(d.end == "timeout").mean(), unreachable=(d.end == "unreachable").mean(),
                path=d.path.mean(), success_path=ok.path.mean() if len(ok) else None,
                elapsed=ok.elapsed.mean() if len(ok) else None,
                after_change=ok.afterChange.mean() if len(ok) else None,
                speed=d.speed.mean(), weighted_speed=d.path.sum()/d.elapsed.sum(), peak=d.peak.max(),
                min_free=d.minFree.mean(), gap_p05=d.minFree.quantile(.05), worst=d.minFree.min(),
                ticks=ticks, interventions=int(d.interventions.sum()), assists=d.interventions.sum()/max(ticks, 1),
                progress_replacements=int(d.overrides.sum()), unmodified=int(d.rawDecisions.sum()),
                scheduled=int(d.scheduled.sum()), switched=int(d.changed.sum()), behind=int(d.behind.sum()),
                max_delay_ms=d.latencyFrames.max()*1000/60,
                long_idle=int((d.maxIdle > 4).sum()), excessive_turns=int((d.turns > 5).sum()),
                median_rotation=d.turns.median(), fraction_away=d.awayTicks.sum()/max(ticks, 1),
                rejected_invalid=n, failure_types={str(k): int(v) for k, v in d.cause.value_counts().items()})


def matched(d):
    # Same numeric seed is shared across some scene generators. Resample
    # numeric map IDs, preserving all scenarios, trained actors and treatments.
    rng = np.random.default_rng(SEED)
    samples = rng.integers(0, len(CFG["test_maps"]), size=(NBOOT, len(CFG["test_maps"])))
    out = []
    pairs = [("guard", "geo"), ("guard", "ppo"), ("guided", "ppo"), ("shield", "ppo"), ("ppo", "blind")]
    for label, subset in [("all", d), ("encounter", d[d.scenario == "encounter"])]:
        for a, b in pairs:
            x, y = subset[subset["mode"] == a], subset[subset["mode"] == b]
            by = ["task", "seed"] if b != "geo" else ["task"]
            pair = x.merge(y, on=by, suffixes=("_a", "_b"), validate="one_to_one" if b != "geo" else "many_to_one")
            assert len(pair) == len(x)
            for field in ["ok", "hit", "minFree", "elapsed", "path"]:
                sub = pair if field not in ("elapsed", "path") else pair[pair.ok_a & pair.ok_b]
                delta = sub[field+"_a"].astype(float)-sub[field+"_b"].astype(float)
                by_map = delta.groupby(sub.map_a).agg(["sum", "size"]).reindex(CFG["test_maps"], fill_value=0)
                agg = by_map.to_numpy()[samples].sum(axis=1)
                rates = agg[:, 0]/np.maximum(1, agg[:, 1])
                lo, hi = np.percentile(rates, [2.5, 97.5])
                out.append(dict(scenario=label, a=a, b=b, metric=field, n=len(delta),
                                mean=delta.mean(), lo=lo, hi=hi, positive=int((delta > 0).sum()),
                                negative=int((delta < 0).sum()), tied=int((delta == 0).sum())))
    return out


def table(lines, rows, title, heading="策略"):
    lines += ["", "## "+title, "",
              "| "+heading+" | 回合 | 到达 | 碰撞 | 超时 | 无路 | 路长 m | 到达 s | 均速 m/s | 峰速 m/s | 净空 m | 干预 |",
              "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|"]
    for name, r in rows:
        elapsed = f"{r['elapsed']:.2f}" if r["elapsed"] is not None else "无"
        lines.append(f"| {name} | {r['n']} | {r['arrived']:.2%} | {r['collision']:.2%} | {r['timeout']:.2%} | "
                     f"{r['unreachable']:.2%} | {r['path']:.1f} | {elapsed} | {r['speed']:.2f} | "
                     f"{r['peak']:.2f} | {r['min_free']:.2f} | {r['assists']:.2%} |")


def plot(d, folder):
    if not FONT:
        return
    fig, axes = plt.subplots(1, 3, figsize=(14, 4.4), layout="constrained")
    palette = ["#657477", "#cf4e1c", "#ae772a", "#007dac", "#00755c", "#725a9c"]
    for i, (name, label) in enumerate(METHOD.items()):
        group = d[d["mode"] == name].groupby("cap")
        for j, series in enumerate([group.ok.mean()*100, group.minFree.mean(),
                                    100*group.interventions.sum()/group.decisions.sum()]):
            if j == 2 and name not in ("guard", "geo", "shield"):
                continue
            axes[j].plot(series.index, series, marker="o", label=label, color=palette[i],
                         linewidth=2, markersize=5, linestyle="--" if name == "guard" else "-")
    for ax, title in zip(axes, ["到达率 (%)", "每回合最小净空均值 (m)", "指令干预率 (%)"]):
        ax.set_title(title, loc="left")
        ax.grid(axis="y", color="#d5dede", linewidth=.6)
        ax.set_xticks(CFG["speed_caps"])
        ax.set_xlabel("水平指令上限 (m/s)")
    handles, labels = axes[0].get_legend_handles_labels()
    fig.legend(handles, labels, ncol=6, frameon=False, loc="outside lower center")
    fig.savefig(folder / "tradeoffs.png", dpi=165)
    plt.close(fig)


def evaluate(split):
    folder = OUT / split
    meta = json.loads((folder / "manifest.json").read_bytes())
    for name, digest in meta["files"].items():
        assert checksum(folder / name) == digest, name
    for name, digest in meta["sources"].items():
        assert checksum(HERE / name) == digest, name
    assert checksum(MODELS / "selection.json") == meta["selection"]
    d = pd.read_csv(folder / "episodes.csv")
    assert len(d) == meta["nEpisodes"] == len(meta["ids"])*10*15*16
    assert set(d["map"]) == set(CFG["test_maps"])
    assert set(d.end).issubset({"arrived", "collision", "timeout", "unreachable"})
    assert not d.duplicated(["task", "mode", "seed"]).any()
    assert (d.groupby("task").size() == 16).all()
    assert (d.changed <= d.scheduled).all()
    assert (d.latencyFrames < 6).all()
    assert (d.interventions <= d.decisions).all()
    d["ok"] = d.end == "arrived"
    d["hit"] = d.end == "collision"
    assert (d.loc[d.ok, "finalError"] <= 1.60001).all()
    assert (d.loc[d.ok, "changed"] == d.loc[d.ok, "scheduled"]).all()
    assert (d.loc[d.hit, "minFree"] <= 0).all()
    data = {"overall": {}, "by": {}, "matched": matched(d)}
    labels = dict(scene=SCENES, scenario=TASKS, cap={i: str(i)+" m/s" for i in CFG["speed_caps"]},
                  seed={i: str(i) for i in [0]+CFG["seeds"]})
    for name in METHOD:
        group = d[d["mode"] == name]
        data["overall"][name] = one(group)
        for key in labels:
            buckets = data["by"].setdefault(key, {})
            buckets[name] = {str(item): one(rows) for item, rows in group.groupby(key)}
        print(split, name, len(group), round(group.ok.mean(), 4), flush=True)
    # NumPy integer scalars in derived columns are normalized for the JSON release.
    normalized = json.loads(json.dumps(data, default=lambda x: x.item(), allow_nan=False))
    json_out(folder / "summary.json", normalized)
    # Compact index for the offline inspector. It has only final outcomes;
    # no state transitions, commands, waypoints or prerecorded flight frames.
    outcomes = {}
    for r in d.itertuples():
        key = f"{r.task}.{r.mode}.{r.seed}"
        outcomes[key] = [r.end, round(r.elapsed, 3), round(r.minFree, 3), r.interventions]
    preview = {name: [r["n"], r["arrived"], r["collision"], r["assists"]]
               for name, r in normalized["overall"].items()}
    (folder / "index.json").write_text(json.dumps({"results": outcomes, "methods": preview},
                                                 separators=(",", ":"))+"\n", encoding="utf-8")
    pd.DataFrame(data["matched"]).to_csv(folder / "paired.csv", index=False, lineterminator="\n")
    title = "主试验" if split == "test" else "密林与光谷压力试验"
    lines = ["# "+title, "", f"共 {meta['nTasks']} 个固定任务，{len(d):,} 回合。"
             "同一任务只运行 1 次确定性几何导航；其余每个控制组分别运行 3 个训练种子。",
             "", "每回合最小净空含失败，负值代表侵入。路长和平均速度按所有回合等权平均，"
             "早撞可能缩短路程；到达时间只对成功回合，从任务开始计时。"
             "峰速取最大实际三维速度，水平请求限速不等于三维速度硬截断。干预率为替换次数除以全部决策。",
             "", "[逐回合](episodes.csv) · [失败](failures.csv) · [试题](tasks.json) · [全部干预](interventions.json.gz) · "
             "[观测样例](examples.json.gz) · [配对比较](paired.csv) · [汇总](summary.json) · [哈希](manifest.json)",
             "", "![速度、净空与干预](tradeoffs.png)"]
    table(lines, [(v, data["overall"][k]) for k, v in METHOD.items()], "总体")
    for key, title in dict(scene="场景", cap="指令上限", scenario="任务", seed="训练种子").items():
        rows = [(label+" · "+labels[key][int(n) if key in ("cap", "seed") else n], row)
                for name, label in METHOD.items() for n, row in data["by"][key][name].items()
                if not (key == "seed" and name == "geo")]
        table(lines, rows, "分"+title)
    lines += ["", "## 失败原因与停滞", "",
              "停滞为连续 4 秒以上速率低于 0.5 m/s。累计绝对偏航超过 5 圈用于提示检查，不自动判定绕圈。", ""]
    for name, label in METHOD.items():
        r = data["overall"][name]
        causes = "、".join(f"{LABELS[k]} {v}" for k, v in r["failure_types"].items()) or "无失败"
        lines.append(f"- {label}：{causes}；长停滞 {r['long_idle']} 回合，累计转动超过 5 圈 {r['excessive_turns']} 回合。"
                     f"改点执行 {r['switched']}/{r['scheduled']}，实际身后 {r['behind']}，最大等待 {r['max_delay_ms']:.1f} ms。")
    lines += ["", "## 配对与不确定性", "",
              "按地图数字编号整组有放回抽样 10,000 次，保留相同编号的不同场景、速度、任务和固定训练种子；"
              "配对几何组在每个种子对中复用。区间只反映这 10 个编号上地图抽样的波动，不是对新训练种子或新城市的保证。"
              "全胜产生的零宽区间尤其不能外推为没有风险。没有对多重比较校正，交会任务为单列诊断。",
              "", "| 比较（前减后） | 到达率差 | 95% 百分位区间 | 改善 / 变差 / 持平 |",
              "|---|---:|---:|---:|"]
    for m in data["matched"]:
        if m["metric"] == "ok":
            context = "全体" if m["scenario"] == "all" else "交会"
            lines.append(f"| {context} · {METHOD[m['a']]} 对 {METHOD[m['b']]} | {m['mean']*100:+.2f} 个百分点 | "
                         f"[{m['lo']*100:+.2f}, {m['hi']*100:+.2f}] | {m['positive']} / {m['negative']} / {m['tied']} |")
    (folder / "README.md").write_text("\n".join(lines)+"\n", encoding="utf-8")
    plot(d, folder)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--primary", action="store_true")
    args = parser.parse_args()
    training()
    evaluate("test")
    if not args.primary:
        evaluate("additional")
