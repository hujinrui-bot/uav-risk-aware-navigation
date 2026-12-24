"""Rebuild the optional CC0 ground pack. Input glTF geometry is never executed."""
from io import BytesIO
import hashlib
import json
import sys

from PIL import Image
import numpy as np

from acquire_surfaces import CACHE, OUT, SESSION, get

if "--direct" in sys.argv:
    SESSION.trust_env = False


def fetch(ref, tag):
    path = CACHE / tag
    if not path.exists() or hashlib.md5(path.read_bytes()).hexdigest() != ref["md5"]:
        data = get(ref["url"]).content
        if hashlib.md5(data).hexdigest() != ref["md5"]:
            raise ValueError("Corrupt asset " + tag)
        path.write_bytes(data)
    return path.read_bytes()


def geometry(name, files, sources):
    ref = files["gltf"]["1k"]["gltf"]
    source = json.loads(fetch(ref, name + ".gltf"))
    key = source["buffers"][0]["uri"]
    buffer = fetch(ref["include"][key], name + ".bin")
    sources.extend([ref["url"], ref["include"][key]["url"]])

    def accessor(index):
        data = source["accessors"][index]
        view = source["bufferViews"][data["bufferView"]]
        assert view["buffer"] == 0 and "byteStride" not in view
        dtype = {5126: "<f4", 5123: "<u2", 5125: "<u4"}[data["componentType"]]
        count = data["count"] * {"VEC3": 3, "VEC2": 2, "SCALAR": 1}[data["type"]]
        offset = view.get("byteOffset", 0) + data.get("byteOffset", 0)
        return np.frombuffer(buffer, np.dtype(dtype), count, offset)

    results = []
    for mesh in source["meshes"]:
        p = mesh["primitives"][0]
        pts = accessor(p["attributes"]["POSITION"]).reshape((-1, 3)).astype(float)
        uv = accessor(p["attributes"]["TEXCOORD_0"]).astype(float)
        indices = accessor(p["indices"]).astype(int)
        size = float(np.ptp(pts[:, 1]))
        if size < 1e-4:
            continue
        pts[:, 0] -= np.median(pts[:, 0])
        pts[:, 2] -= np.median(pts[:, 2])
        pts[:, 1] -= pts[:, 1].min()
        pts /= size
        results.append(dict(pos=pts.round(4).flatten().tolist(), uv=uv.round(5).tolist(), idx=indices.tolist()))
    results.sort(key=lambda r: len(r["idx"]))
    print(name, len(results), "variants, triangles", [len(x["idx"])//3 for x in results[:5]], flush=True)
    return results[:2]


def main():
    credits, shapes = {}, {}
    for name, kind in [("grass_bermuda_01", "grass"), ("fern_02", "fern"), ("forest_floor", "earth"),
                       ("rectangular_paving", "pavement"), ("asphalt_02", "asphalt")]:
        print("Downloading", name, flush=True)
        files = get("https://api.polyhaven.com/files/" + name).json()
        info = get("https://api.polyhaven.com/info/" + name).json()
        sources = []

        def bitmap(channel):
            ref = files[channel]["1k"]["jpg"]
            sources.append(ref["url"])
            return Image.open(BytesIO(fetch(ref, name + "_" + channel + ".jpg")))

        if kind in ("fern", "grass"):
            shapes[kind] = geometry(name, files, sources)
            diffuse = bitmap("Diffuse").convert("RGBA")
            diffuse.putalpha(bitmap("Alpha").convert("L"))
            diffuse.thumbnail((768, 768), Image.Resampling.LANCZOS)
            diffuse.save(OUT / (kind + ".webp"), quality=86, method=5)
        else:
            normal = bitmap("nor_gl").convert("RGB")
            normal.thumbnail((768, 768), Image.Resampling.LANCZOS)
            normal.save(OUT / (kind + "_nor.jpg"), quality=91, optimize=True)
        credits[kind] = dict(page="https://polyhaven.com/a/" + name, authors=info["authors"],
                             files=sources, license="CC0-1.0")
    (OUT / "vegetation.json").write_text(json.dumps(shapes, separators=(",", ":")) + "\n", encoding="ascii")
    (OUT / "ground-credits.json").write_text(json.dumps(credits, ensure_ascii=False, indent=2) + "\n",
                                             encoding="utf-8")


if __name__ == "__main__":
    main()
