"""Check and summarize follow-up studies without pooling their different tasks."""
from argparse import ArgumentParser
import gzip
import json

from report import (COLORS, FONT, HERE, METHOD, MODELS, NBOOT, OUT, ROOT, SEED,
                    TASKS, SCENES, checksum, json_out, np, pd, plt)

SCENES["lanes"] = "街坊"
TASKS.update(opposite="跨区", switch="连续改点", near="近障点", special="专项")
VERSIONS = dict(geometry="几何", base="原策略", dense="密林版", new="补训", original="原过滤",
                response="延迟预测", reserve="低静态余量", local="局部专项")
STUDIES = dict(dense="密林课程", subgoal="混合子目标课程", filter="保护器诊断",
               district="新增街区 · 原始策略", local="新增街区 · 局部专项")


def read(path):
    return json.loads(path.read_bytes())


def collect(study):
    folder = OUT / study
    d = pd.read_csv(folder / "episodes.csv")
    if "version" not in d:
        d["version"] = "base" if study == "district" else study
    if study in ("district", "filter", "local"):
        meta = read(folder / "manifest.json")
        for name, digest in meta["sources"].items():
            assert checksum(HERE / name) == digest, name
        assert checksum(folder / "episodes.csv") == meta["table"]
        assert set(d["map"]) == set(meta["maps"])
        assert len(d) == meta["episodes"]
        if "tasks" in meta:
            assert checksum((MODELS if study == "district" else folder)/"selection.json") == meta["selection"]
            assert checksum(folder / "tasks.json") == meta["tasks"]
            assert meta["perTask"] == (16 if study == "district" else 7)
            assert (d.invalid == 1).all() and (d.latencyFrames < 6).all()
            assert set(d["map"]) == set(read(HERE / "district-protocol.json")["maps"])
            assert set(d.scene) == set(SCENES)
    else:
        cfg = read(HERE / ("transfer.json" if study == "dense" else "subgoal.json"))
        assert set(d["map"]) == set(cfg["heldout"])
        assert not set(d["map"]).intersection(cfg["validation"])
        assert len(d) == (5850 if study == "dense" else 16800)
    per_task = dict(dense=13, subgoal=28, filter=18, district=16, local=7)
    assert (d.groupby("task").size() == per_task[study]).all()
    assert set(d.end).issubset({"arrived", "collision", "timeout", "unreachable"})
    assert (d.interventions <= d.decisions).all()
    assert not d.duplicated(["task", "mode", "seed", "version"]).any()
    d["success"] = d.end == "arrived"
    d["collision"] = d.end == "collision"
    assert (d.loc[d.collision, "minFree"] <= 0).all()
    if "scheduled" in d:
        assert (d.loc[d.success, "scheduled"] == d.loc[d.success, "changed"]).all()
        assert (d.loc[d.success, "finalError"] <= 1.60001).all()
    return d


def metrics(g):
    ok = g[g.success]
    return dict(n=len(g), arrived=int(g.success.sum()), collisions=int(g.collision.sum()),
                timeouts=int((g.end == "timeout").sum()), no_route=int((g.end == "unreachable").sum()),
                arrival_rate=g.success.mean(), collision_rate=g.collision.mean(),
                speed=g.speed.mean(), path=g.path.mean(), arrival_time=ok.elapsed.mean(),
                gap=g.minFree.mean(), worst=g.minFree.min(), gap_p05=g.minFree.quantile(.05),
                intervention=g.interventions.sum()/g.decisions.sum(), decisions=int(g.decisions.sum()),
                interventions=int(g.interventions.sum()), peak=g.peak.max() if "peak" in g else np.nan,
                long_idle=int((g.maxIdle > 4).sum()) if "maxIdle" in g else np.nan,
                rotation_alert=int((g.turns > 5).sum()) if "turns" in g else np.nan)


def comparisons(d, a, b):
    left, right = d[d.version == a], d[d.version == b]
    result = []
    for mode in sorted(set(left["mode"]).intersection(right["mode"])):
        p = left[left["mode"] == mode].merge(right[right["mode"] == mode],
            on=["task", "seed", "map", "scene"], suffixes=("_a", "_b"), validate="one_to_one")
        assert len(p) == (left["mode"] == mode).sum()
        for scope in ["all", *sorted(p.scene.unique())]:
            g = p if scope == "all" else p[p.scene == scope]
            m = g.groupby("map")
            draws = np.random.default_rng(SEED).integers(0, m.ngroups, (NBOOT, m.ngroups))
            def bootstrap(num, den):
                return m[num].sum().to_numpy()[draws].sum(axis=1)/m[den].sum().to_numpy()[draws].sum(axis=1)
            for key in ["success", "collision", "minFree", "intervention", "speed"]:
                if key == "intervention":
                    est = (g.interventions_a.sum()/g.decisions_a.sum()-g.interventions_b.sum()/g.decisions_b.sum())
                    samples = bootstrap("interventions_a", "decisions_a")-bootstrap("interventions_b", "decisions_b")
                else:
                    delta = g[key+"_a"].astype(float)-g[key+"_b"].astype(float)
                    est = delta.mean()
                    samples = delta.groupby(g["map"]).mean().to_numpy()[draws].mean(axis=1)
                lo, hi = np.quantile(samples, [.025, .975])
                result.append(dict(mode=mode, scene=scope, a=a, b=b, pairs=len(g),
                                   metric=key, estimate=est, lo=lo, hi=hi))
    return result


def curves(folder, study):
    meta = read(folder / "models.json")
    records = []
    for item in meta:
        path = MODELS / study / f"ppo-{item['seed']}"
        assert item["sha256"] == checksum(path/"actor.json")
        for x in read(path/"training.json"):
            record = dict(seed=item["seed"], additional_steps=x["additional_steps"], score=x["score"],
                          seconds=x["seconds"], selected=x["additional_steps"] == item["steps"]-item["base"])
            record["total_arrived"] = x["arrived"]/x["episodes"]
            record["total_collided"] = x["collision"]/x["episodes"]
            for m, g in x.get("groups", {}).items():
                record[m+"_arrived"] = g["arrival"] if "arrival" in g else g["arrived"]/g["episodes"]
                record[m+"_intervention"] = g["intervention"]
            records.append(record)
    d = pd.DataFrame.from_records(records)
    assert d.selected.sum() == 3
    d.to_csv(folder/"training.csv", index=False, lineterminator="\n")
    if not FONT:
        return
    fields = [("score", "选模分数")]
    if study == "dense":
        fields += [("total_arrived", "裸策略到达率"), ("total_collided", "裸策略碰撞率")]
    else:
        fields += [("guided_arrived", "带引导、无过滤到达率"), ("guard_intervention", "双保护干预率")]
    fig, axes = plt.subplots(1, 3, figsize=(13, 4.2), layout="constrained")
    for ax, (field, title) in zip(axes, fields):
        for color, (seed, g) in zip(COLORS, d.groupby("seed")):
            x = g.additional_steps/1e6
            ax.plot(x, g[field], "o-", color=color, linewidth=1.6, markersize=3, label=f"种子 {seed}")
            ax.scatter(x[g.selected], g.loc[g.selected, field], marker="D", s=55,
                       color=color, edgecolor="white", linewidth=.8, zorder=3)
        ax.set_title(title, loc="left")
        ax.set_xlabel("追加环境步数（百万）")
        ax.grid(axis="y", color="#d6dfe0", linewidth=.6)
    handles, labels = axes[0].get_legend_handles_labels()
    fig.legend(handles, labels, ncol=3, frameon=False, loc="outside lower center")
    fig.suptitle(STUDIES[study]+"  /  验证集  ·  菱形为各种子选中的检查点")
    fig.savefig(folder/"training.png", dpi=158)
    plt.close(fig)


def make_index(study, d):
    folder = OUT / study
    manifest = read(folder/"manifest.json")
    parts = ROOT/"runs/fpv/district-logs"/manifest["family"]
    if parts.exists():
        changes, examples = [], {}
        for file, digest in manifest["logs"].items():
            assert checksum(parts/file) == digest
            pack = json.loads(gzip.decompress((parts/file).read_bytes()))
            changes.extend(pack["changes"])
            for name, case in pack["examples"].items():
                examples.setdefault(case["result"]["scene"]+"."+name, case)
        assert sum(len(row[-1]) for row in changes) == d.interventions.sum()
        payload = {"columns": ["task", "mode", "seed", "edits"],
                   "edits": ["t", "reason", "rawFree", "free", "raw", "cmd"], "records": changes}
        for name, info in (("interventions", payload), ("examples", examples)):
            data = json.dumps(info, separators=(",", ":")).encode()
            (folder/(name+".json.gz")).write_bytes(gzip.compress(data, compresslevel=7, mtime=0))
    else:
        file = folder/"interventions.json.gz"
        payload = json.loads(gzip.decompress(file.read_bytes()))
        assert sum(len(row[-1]) for row in payload["records"]) == d.interventions.sum()
    terminals = {f"{r.task}.{r.mode}.{r.seed}":
                 [r.end, round(r.elapsed, 3), round(r.minFree, 3), r.interventions] for r in d.itertuples()}
    def summary(rows):
        return {mode: [len(g), g.success.mean(), g.collision.mean(), g.interventions.sum()/g.decisions.sum()]
                for mode, g in rows.groupby("mode")}

    data = dict(results=terminals, methods=summary(d),
                scenes={scene: summary(g) for scene, g in d.groupby("scene")},
                speeds={f"{scene}.{cap}": summary(g) for (scene, cap), g in d.groupby(["scene", "cap"])})
    (folder/"index.json").write_text(json.dumps(data, separators=(",", ":"))+"\n", encoding="ascii")


def compare_geometry(a, b):
    # The raw second measurement stays in local/episodes.csv. Aggregate the
    # original baseline exactly once; never choose the better of two runs.
    def geo(d):
        return d[d["mode"] == "geo"].drop(columns="version").set_index("task").sort_index()

    left, right = geo(a), geo(b)
    pd.testing.assert_index_equal(left.index, right.index)
    columns = ["map", "scene", "scenario", "cap", "seed", "end", "cause",
               "scheduled", "changed", "invalid", "closed"]
    pd.testing.assert_frame_equal(left[columns], right[columns])
    differing = left.compare(right, result_names=("district", "local"))
    if differing.empty:
        return []
    audit = read(OUT/"audit/repeat.json")
    assert audit["total"] == len(a)+len(b) and not audit["outcomesChanged"]
    for family in ("district", "local"):
        assert checksum(OUT/family/"index.json") == audit["archives"][family]
    recorded = {x["key"] for x in audit["differences"] if x["key"].endswith(".geo.0")}
    assert recorded == {key+".geo.0" for key in differing.index}
    rows = ["", "### 重复基线核对", "",
            "两次几何运行的任务、成功判据和结局相同，以下连续量未能逐项复现。"
            "第一次作为对照，第二次仍保留在本目录逐回合表。具体原因尚未确定。"
            "另按相反顺序重建每张地图，并从实时入口复算全部记录，"
            "见[核验明细](../audit/repeat.json)。", "",
            "| 任务 | 轮次 | 耗时 (s) | 航程 (m) | 最小净空 (m) | 干预 |",
            "|---|---|---:|---:|---:|---:|"]
    for key in differing.index:
        for group, table in [("原始对照", left), ("专项复测", right)]:
            r = table.loc[key]
            rows.append(f"| {key} | {group} | {r.elapsed:.4f} | {r.path:.4f} | {r.minFree:.4f} | {r.interventions} |")
    return rows


def summarize(study):
    folder = OUT / study
    d = collect(study)
    if study in ("local", "district"):
        make_index(study, d)
    pairs = []
    if study == "local":
        match = collect("district")
        assert checksum(folder/"tasks.json") == checksum(OUT/"district"/"tasks.json")
        repeated = compare_geometry(match, d)
        d = pd.concat([match, d[d["mode"] != "geo"]], ignore_index=True)
        pairs += comparisons(d, "local", "base")
    elif study == "filter":
        for variant in ("response", "reserve"):
            pairs += comparisons(d, variant, "original")
    elif study != "district":
        pairs += comparisons(d, "new", "base")
        if study == "subgoal":
            pairs += comparisons(d, "new", "dense")
    d[~d.success].to_csv(folder/"failures.csv", index=False, lineterminator="\n")
    records = []
    for group in [None, "seed", "scene", "scenario", "cap"]:
        columns = ["mode", "version"]+([group] if group else [])
        for key, batch in d.groupby(columns):
            records.append(dict(mode=key[0], version=key[1], by=group or "all",
                                label=str(key[2]) if group else "all", **metrics(batch)))
    stats = pd.DataFrame.from_records(records)
    stats.to_csv(folder/"summary.csv", index=False, lineterminator="\n")
    lines = ["# "+STUDIES[study], "", f"{d.task.nunique()} 个固定任务，{len(d):,} 个比较回合，"
             f"{d['map'].nunique()} 个随机编号，{d.scene.nunique()} 类场地。"
             "各组在同一任务上使用相同的动力学种子和目标日程。", "",
             "[逐回合](episodes.csv) · [失败](failures.csv) · [分组统计](summary.csv)"]
    if study == "local":
        lines += ["", "本页比较表合并了[旧模型的同题记录](../district/episodes.csv)和专项模型。"
                  "重复计算的几何结果只列一次。专项网络只用于给定子目标，不把裸策略结果归于专项网络。"]
        lines += repeated
    if study in ("local", "dense", "subgoal"):
        curves(folder, study)
        lines += ["", "[检查点与哈希](models.json) · [训练记录](training.csv) · [导出校验](parity.json)",
                  "", "![独立验证](training.png)"]
    if study == "filter":
        lines += ["", "[已知碰撞案例，与统计分开](diagnosis.json)。原过滤为冻结算法；延迟预测重新检查近距移动对象、"
                  "执行延迟、上一指令和换向代价；低静态余量在此基础上放松静态间距。每决策新增耗时列只计追加计算。"
                  "修复两个开发案例不意味着消除了独立测试中的其他碰撞。"]
    if study in ("district", "local"):
        lines += ["", "[设题](tasks.json) · [协议](../../../city/live/district-protocol.json) · [校验清单](manifest.json) · "
                  "[干预记录](interventions.json.gz) · [碰撞样本](examples.json.gz)。"
                  "连续改点在第 103、222、313 个物理帧。专项：林地穿过移动通道、汉街往返水岸、广场跨环岛改点、"
                  "天地第 193 帧封路、街坊由侧巷穿行。终点 1.6 m 内且速率不超过 2.5 m/s，最后一次改点后 65 s 超时。"]
        lines += ["", "## 场景内行为", "",
                  "| 方法 | 楼群穿过门洞的回合 | 门洞累计 | 中街封路后到达 | 汉街与行人最近净空中位数 | 改点执行 |",
                  "|---|---:|---:|---:|---:|---:|"]
        for (m, v), x in d.groupby(["mode", "version"]):
            t = x[x.scene == "lanes"]
            g = x[(x.scene == "tiandi") & (x.scenario == "special")]
            h = x[x.scene == "han"].pedestrianMin.median()
            lines.append(f"| {METHOD[m]} · {VERSIONS[v]} | {(t.portals>0).sum()}/{len(t)} | "
                         f"{t.portals.sum()} | {(g.success & (g.closed == 1)).sum()}/{len(g)} | {h:.2f} m | "
                         f"{x.changed.sum()}/{x.scheduled.sum()} |")
        lines += ["", "门洞只在机体中心从一侧跨出另一侧时计入，每回合相同门洞至多计一次。行人净空按 20 Hz 采样，"
                  "以伞与身体的保守外接盒为准，不等于有意避让的次数。碰撞判定仍为 60 Hz。"]
    if pairs:
        pd.DataFrame(pairs).to_csv(folder/"paired.csv", index=False, lineterminator="\n")
        lines += ["", "## 配对差异", "", "前者减后者，单位为百分点。"
                  "按地图数字编号整组有放回抽取 10,000 次，保持各场景、训练种子、任务和速度配对。"
                  "区间仅反映这些地图编号的波动，不是新训练种子、实景或实飞成功率的区间。"
                  "探索性比较未校正多重检验。[更多分项](paired.csv)。",
                  "", "| 组别 | 指标 | 差值 | 95% 百分位区间 |", "|---|---|---:|---:|"]
        for row in pairs:
            if row["scene"] != "all" or row["metric"] not in ("success", "intervention"):
                continue
            if row["metric"] == "intervention" and row["mode"] not in ("guard", "shield"):
                continue
            name = METHOD[row["mode"]]+" · "+VERSIONS[row["a"]]+" 对 "+VERSIONS[row["b"]]
            label = "到达率" if row["metric"] == "success" else "干预率"
            lines.append(f"| {name} | {label} | {100*row['estimate']:+.2f} | "
                         f"[{100*row['lo']:+.2f}, {100*row['hi']:+.2f}] |")
    lines += ["", "路长、速度、每回合最低净空均值含失败回合。到达时间只统计成功。干预为改写指令次数除以总决策。"
              "完整汇总另列无路、5% 分位净空、最小值；停滞和偏航圈数仅为诊断。"]
    for field, title in (("all", "总体"), ("scene", "场景"), ("seed", "训练种子"), ("cap", "限速")):
        lines += ["", "## "+title, "", "| 方法 | 回合 | 到达 | 碰撞 | 超时 | 无路 | 路长 m | 到达 s | 均速 m/s | 净空 m | 干预 |",
                  "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|"]
        for r in stats[stats.by == field].itertuples():
            if field == "seed" and r.mode == "geo":
                continue
            name = METHOD[r.mode]+" · "+VERSIONS[r.version]
            if field != "all":
                name += " · "+SCENES.get(r.label, r.label)
            t = f"{r.arrival_time:.2f}" if r.arrived else "无"
            lines.append(f"| {name} | {r.n} | {r.arrival_rate:.2%} | {r.collision_rate:.2%} | {r.timeouts} | "
                         f"{r.no_route} | {r.path:.1f} | {t} | {r.speed:.2f} | {r.gap:.2f} | {r.intervention:.2%} |")
    (folder / "README.md").write_text("\n".join(lines)+"\n", encoding="utf-8")
    print(study, stats.loc[stats.by == "all", ["mode","version","n","arrived","collisions","timeouts","gap","intervention"]].round(4).to_string(index=False))


if __name__ == "__main__":
    parser = ArgumentParser()
    parser.add_argument("study", nargs="+", choices=list(STUDIES))
    for name in parser.parse_args().study:
        summarize(name)
