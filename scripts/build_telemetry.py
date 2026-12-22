"""Build the public aggregate review from two fixed public inputs only."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import sys
from urllib.request import Request, urlopen

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from risknav.ros_bridge import PUBLIC, digest
from risknav.telemetry import analyze, load_euroc


REV = "90dabb5ec79946ae42fd2e1e91d4e69aabe1e25d"
BASE = "https://api.github.com/repos/HKUST-Aerial-Robotics/VINS-Mono/contents/benchmark_publisher/config"
DISK = [0., 0., .3]  # Virtual geometry in each local frame. Not a surveyed obstacle.


def source(root, name, checksum, fetch):
    path = root / (name + ".csv")
    url = "%s/%s/data.csv?ref=%s" % (BASE, name, REV)
    if not path.exists() and fetch:
        root.mkdir(parents=True, exist_ok=True)
        request = Request(url, headers={"Accept": "application/vnd.github.raw+json"})
        with urlopen(request, timeout=60) as resp:
            data = resp.read(7_000_000)
        if hashlib.sha256(data).hexdigest() != checksum:
            raise ValueError("download was incomplete or changed: %s" % name)
        with path.open("xb") as f:
            f.write(data)
    if not path.is_file() or digest(path) != checksum:
        raise ValueError("missing or changed public CSV: %s" % name)
    return path


def mean_angle(rows, field):
    angles = [r[field] for r in rows if r[field] is not None]
    if not angles:
        return None
    return round(math.atan2(sum(map(math.sin, angles)), sum(map(math.cos, angles))), 5)


def aggregate(result):
    """200 ms windows, never distribute source logs, headers or raw pose samples."""
    bins = {}
    for row in result["frames"]:
        bins.setdefault(int(round(row["t"]*100000)) // 20000, []).append(row)
    frames = []
    for group in bins.values():
        speeds = [r["speed"] for r in group if r["speed"] is not None]
        xyz = np.mean([r["xyz"] for r in group], axis=0)
        frames.append(dict(t=round(group[-1]["t"], 4), xyz=xyz.round(3).tolist(),
                           speed=round(float(np.mean(speeds)), 4) if speeds else None,
                           axis=mean_angle(group, "axis"), course=mean_angle(group, "course"),
                           clearance=round(min(r["clearance"] for r in group), 5), gap=False))
    return frames


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--data", type=Path, default=ROOT / "runs")
    p.add_argument("--download", action="store_true", help="fetch missing known inputs from GitHub")
    args = p.parse_args()
    entries = []
    for checksum, name in PUBLIC.items():
        file = source(args.data, name, checksum, args.download)
        report = analyze(load_euroc(file), disk=DISK)
        if report["metrics"]["gap_count"]:
            raise ValueError("public reference must not contain gaps")
        report["source"] = dict(origin="EuRoC", sequence=name, sha256=checksum,
                                repository="HKUST-Aerial-Robotics/VINS-Mono", revision=REV)
        report["frames"] = aggregate(report)
        report["window_s"] = .2
        entries.append(report)
        print(name, report["metrics"])
    summary = [{k: v for k, v in report.items() if k not in ("frames", "window_s")}
               for report in entries]
    out = ROOT / "docs" / "results" / "telemetry"
    out.mkdir(exist_ok=True, parents=True)
    with (out / "summary.json").open("w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(summary, indent=2, allow_nan=False)+"\n")
    data = json.dumps(entries, allow_nan=False, separators=(",", ":"))
    with (out / "windows.js").open("w", encoding="utf-8", newline="\n") as f:
        f.write("window.trajectoryWindows = " + data + ";\n")


if __name__ == "__main__":
    main()
