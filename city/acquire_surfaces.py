"""Optional rebuild of CC0 textures for the browser. Requires Pillow and requests."""
from hashlib import md5
from pathlib import Path
import json
import requests
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / "runs" / "wuhan"
OUT = ROOT / "city" / "textures"
OUT.mkdir(exist_ok=True)
CACHE.mkdir(parents=True, exist_ok=True)
SESSION = requests.Session()
SESSION.headers["User-Agent"] = "RiskNavAcquisition/1.0 (+https://github.com/hujinrui-bot/uav-risk-aware-navigation)"
SOURCES = {
    "sky": "kloofendal_48d_partly_cloudy_puresky",
    "turf": "leafy_grass",
    "asphalt": "asphalt_02",
    "pavement": "rectangular_paving",
    "brick": "brick_wall_006",
    "stone": "concrete_tile_facade",
    "earth": "forest_floor",
}


def get(url):
    result = SESSION.get(url, timeout=80)
    result.raise_for_status()
    return result


def main():
    metadata = {}
    for key, asset in SOURCES.items():
        print("Preparing", key, flush=True)
        files = get("https://api.polyhaven.com/files/" + asset).json()
        info = get("https://api.polyhaven.com/info/" + asset).json()
        ref = files["tonemapped"] if key == "sky" else files["Diffuse"]["1k"]["jpg"]
        path = CACHE / (key + "-source.jpg")
        if not path.exists() or md5(path.read_bytes()).hexdigest() != ref["md5"]:
            raw = get(ref["url"]).content
            if md5(raw).hexdigest() != ref["md5"]:
                raise ValueError("Source checksum mismatch for " + asset)
            path.write_bytes(raw)
        img = Image.open(path).convert("RGB")
        img.thumbnail((4096, 2048) if key == "sky" else (768, 768), Image.Resampling.LANCZOS)
        img.save(OUT / (key + ".jpg"), quality=89, optimize=True)
        metadata[key] = dict(source="https://polyhaven.com/a/" + asset, authors=info["authors"],
                             original=ref["url"], license="CC0-1.0", md5=ref["md5"])
        (OUT / "credits.json").write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
