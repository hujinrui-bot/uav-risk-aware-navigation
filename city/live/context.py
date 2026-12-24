"""Show the real map context independently of the synthetic navigation sandbox."""
import json

from matplotlib.collections import LineCollection, PolyCollection
from matplotlib.patches import Polygon
import numpy as np

from report import ROOT, OUT, FONT, plt

SITES = [
    ("tower", "蛇山周边", [147, 6], 0),
    ("han", "楚河汉街周边", [-323, -336], .65),
    ("plaza", "光谷广场周边", [0, 0], -.14),
    ("tiandi", "光谷天地周边", [-80, 24], -1.46),
]


def context():
    raw = json.loads((ROOT/"docs/city/wuhan.json").read_bytes())
    fig, axes = plt.subplots(2, 2, figsize=(12, 10), layout="constrained")
    colors = {"wood": "#a5c9ac", "grass": "#d6e5c3", "lake": "#87bdd0", "river": "#87bdd0"}
    for ax, (site, title, xy, angle) in zip(axes.flat, SITES):
        d = next(p for p in raw["sites"] if p["id"] == site)
        ax.set_aspect("equal")
        ax.set_facecolor("#f4f3ef")
        ax.set_title(title+f"   {d['lon']:.4f}°E  {d['lat']:.4f}°N" if FONT else site, loc="left")
        for key, fill in colors.items():
            ax.add_collection(PolyCollection([r[2] for r in d["areas"] if r[1] == key], color=fill))
        ax.add_collection(PolyCollection([b[2] for b in d["buildings"]], color="#c1c7ca", edgecolors="#9faab0", linewidths=.3))
        streets = [s for s in d["streets"] if s[2] >= 0]
        lines = [s[-1] for s in streets]
        widths = [1.7 if s[0] in ("primary", "trunk", "secondary") else .5 if s[0] == "path" else .98 for s in streets]
        ax.add_collection(LineCollection(lines, colors="#687882", linewidths=widths))
        c, s = np.cos(angle), np.sin(angle)
        corners = np.array([[-100, -60], [-100, 60], [100, 60], [100, -60]])@np.array([[c, s], [-s, c]])+xy
        ax.add_patch(Polygon(corners, fill=False, linewidth=1.8, color="#a54024", linestyle="--", zorder=5))
        ax.plot(0, 0, "o", color="#a54024", markersize=3)
        ax.set_xlim(-610, 610)
        ax.set_ylim(530, -530)
        ax.tick_params(labelsize=8)
    if FONT:
        fig.suptitle("公开地图环境参考   |   单位：米   |   虚线仅为 200 × 120 米尺度参照，不是扫描范围", fontsize=14)
    fig.supxlabel("© OpenStreetMap contributors · OpenFreeMap / OpenMapTiles · ODbL · Synthetic near-field layouts not shown", fontsize=10)
    fig.savefig(OUT/"context.png", dpi=148)
    plt.close(fig)


if __name__ == "__main__":
    context()
