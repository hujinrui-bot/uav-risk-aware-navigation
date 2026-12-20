"""Build the standalone interactive flight review; no external executable scripts."""
from pathlib import Path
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
    encoded = json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")).replace("<", "\\u003c")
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
 .tabs{gap:17px}
}
"""
    template = read("web/index.html")
    template = template.replace('<link rel="stylesheet" href="/style.css">', "<style>"+read("web/style.css")+"</style>")
    template = template.replace('<link rel="stylesheet" href="/flight.css">', "<style>"+read("web/flight.css")+extra+"</style>")
    template = template.replace('<script src="/app.js" defer></script>', "")
    template = template.replace("</nav>", '<a href="https://github.com/hujinrui-bot/uav-risk-aware-navigation">源代码与复算</a></nav>')
    template = template.replace("</body>", "<script>window.researchArchive="+encoded+";\n"+read("web/app.js")+"</script></body>")
    (ROOT/"docs/index.html").write_text(template,encoding="utf-8")


if __name__ == "__main__":
    main()
