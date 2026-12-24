"""Optional CC0 prop preprocessing. No external scripts or shaders are loaded."""
from io import BytesIO
import json
import subprocess

from PIL import Image

from acquire_ground import fetch, get, CACHE, OUT

INPUT = {
    "rocks": ("rock_moss_set_01", 950),
    "stump": ("tree_stump_01", 990),
    "bench": ("painted_wooden_bench", 870),
    "planter": ("planter_box_01", 650),
    "divider": ("concrete_road_barrier", 820),
    "trunk": ("dead_tree_trunk", 1160),
}


def main():
    credits, entries = {}, {}
    for label, (name, limit) in INPUT.items():
        print("Preparing", label, flush=True)
        files = get("https://api.polyhaven.com/files/"+name).json()
        info = get("https://api.polyhaven.com/info/"+name).json()
        gltf = files["gltf"]["1k"]["gltf"]
        data = json.loads(fetch(gltf, name+".gltf"))
        assert len(data["buffers"]) == 1
        binary = gltf["include"][data["buffers"][0]["uri"]]
        fetch(binary, name+".bin")
        refs = [gltf, binary]
        for key in ("Diffuse", "nor_gl"):
            ref = files[key]["1k"]["jpg"]
            img = Image.open(BytesIO(fetch(ref, name+"_"+key+".jpg"))).convert("RGB")
            img.thumbnail((768, 768) if label == "rocks" else (512, 512), Image.Resampling.LANCZOS)
            img.save(OUT/(label+("_n" if key == "nor_gl" else "")+".webp"), method=5, quality=87)
            refs.append(ref)
        credits[label] = dict(source="https://polyhaven.com/a/"+name, license="CC0-1.0", authors=info["authors"],
                              original=[dict(url=ref["url"], md5=ref["md5"]) for ref in refs])
        entries[label] = dict(name=name, limit=limit)
    (OUT/"props-credits.json").write_text(json.dumps(credits, indent=2, ensure_ascii=False)+"\n", encoding="utf-8")
    (CACHE/"props-input.json").write_text(json.dumps(entries), encoding="ascii")
    subprocess.run(["node", str(OUT.parent/"props.mjs")], check=True)


if __name__ == "__main__":
    main()
