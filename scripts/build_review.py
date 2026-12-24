"""Build the standalone interactive flight review; no external executable scripts."""
from pathlib import Path
import base64
import gzip
import json

ROOT = Path(__file__).resolve().parents[1]


def read(name):
    return (ROOT / name).read_text(encoding="utf-8")


def main():
    archived = json.loads(read("docs/results/quality-v2/viewer.json"))
    cases = json.loads(read("docs/results/paired/paired-cases.json"))
    analysis = json.loads(read("docs/results/paired/analysis.json"))
    episodes = json.loads(read("docs/results/quality-v2/episodes.json"))
    for replay in archived["replays"]:
        replay["metrics"] = next(row for row in episodes if row["eval_seed"] == replay["seed"]
            and row["controller"] == replay["controller"] and row["mode"] == replay["mode"]
            and row["training_seed"] == replay["training_seed"])
    data = dict(study=dict(groups=archived["study"]["groups"]), replays=archived["replays"],
                cases=cases, paired=analysis)
    # Share repeated per-frame obstacle data across the policies on the same map.
    snapshots = {}
    for trace in [*data["replays"], *(run["replay"] for case in cases for run in case["runs"])]:
        for frame in trace["frames"]:
            key = json.dumps(frame["obstacles"], sort_keys=True, allow_nan=False, separators=(",", ":"))
            frame["obstacles"] = snapshots.setdefault(key, len(snapshots))
    data["snapshots"] = [json.loads(key) for key in snapshots]
    payload = json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()
    encoded = base64.b64encode(gzip.compress(payload, mtime=0)).decode("ascii")
    extra = """
#planning-view{grid-template-areas:"map data" "results results";grid-template-columns:minmax(0,1fr) 357px}
main {max-width:1320px;width:100%;margin:0 auto}
#map-canvas{height:clamp(480px,calc(100vh - 228px),790px)}
.tabs a{font-size:13px;align-self:center;text-decoration:none}
#scenario-form,#tab-history,#refresh-study{display:none}
@media(max-width:990px){
 #planning-view{grid-template-columns:minmax(0,1fr);grid-template-areas:"map" "data" "results"}
 #map-canvas{height:clamp(340px,105vw,560px)}
}
@media(max-width:540px){
 #cases-field{order:-1;margin:4px 0 12px}
 #telemetry{display:flex;flex-direction:column}
 .tabs{gap:5px 12px;padding-inline:10px;justify-content:space-between}
 .tabs :is(a,button){font-size:12px}
}
"""
    template = read("web/index.html")
    template = template.replace('<link rel="stylesheet" href="/style.css">', "<style>"+read("web/style.css")+"</style>")
    template = template.replace('<link rel="stylesheet" href="/flight.css">', "<style>"+read("web/flight.css")+extra+"</style>")
    template = template.replace('  <script src="/app.js" defer></script>', "")
    template = template.replace("</nav>", '<a href="https://github.com/hujinrui-bot/uav-risk-aware-navigation">源代码与复算</a></nav>')
    bootstrap = """
    (async () => {
      const bytes = Uint8Array.from(atob("ARCHIVED_BYTES"), c => c.charCodeAt(0));
      const plain = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
      const archive = await new Response(plain).json();
      const traces = archive.replays.concat(archive.cases.flatMap(c => c.runs.map(r => r.replay)));
      for (const trace of traces) {
        for (const f of trace.frames) f.obstacles = archive.snapshots[f.obstacles];
      }
      window.researchArchive = archive;
    APPLICATION
    })().catch(() => {
      document.querySelector("#connection-status").textContent = "回放未加载";
      document.querySelector("#canvas-empty").textContent = "当前浏览器无法读取压缩轨迹，请使用新版浏览器或本机程序。";
    });
    """
    script = bootstrap.replace("ARCHIVED_BYTES", encoded).replace("APPLICATION",read("web/app.js"))
    template = template.replace("</body>", "<script>"+script+"</script></body>")
    (ROOT/"docs/lab.html").write_text(template,encoding="utf-8")


if __name__ == "__main__":
    main()
