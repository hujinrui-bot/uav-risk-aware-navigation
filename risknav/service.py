"""Local planning workbench. Run with: python -m risknav.service --port 8792."""

import argparse
from datetime import datetime, timezone
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
from pathlib import Path
import re
import threading
from urllib.parse import urlsplit
import uuid


from . import quality
from .environment import RiskNavEnv
from .scenarios import World


ROOT = Path(__file__).resolve().parents[1]
MAX_BODY = 65536
MAX_SEED = 2**53 - 1
SESSION_ID = re.compile(r"[0-9a-f]{32}\Z")
CONTROLLERS = {
    "goal": "目标直指", "route": "全局路线跟随", "route_mpc": "路线引导预测控制",
    "ppo": "PPO 策略", "ppo_filter": "PPO + 安全过滤", "ppo_guided": "PPO + 路线引导",
}
MODES = ("baseline", "risk")
STATIC = {"/lab.html": ("index.html", "text/html"),
          "/app.js": ("app.js", "text/javascript"), "/style.css": ("style.css", "text/css"),
          "/flight.css": ("flight.css", "text/css")}
FILMS = ("housing", "dense", "homes", "survey", "waterfront", "woodland", "roundabout", "diversion", "long")
VIDEO_PATHS = {f"/videos/{film}.mp4" for film in FILMS}
TELEMETRY_FILES = {
    "/index.html": "text/html", "/city/flight.js": "text/javascript", "/city/site.css": "text/css",
    "/city/packs/program.js": "text/javascript",
    **{f"/city/packs/{f.name}": "text/javascript" for f in (ROOT / "docs/city/packs").glob("data-*.js")
       if f.stem.removeprefix("data-").isdigit()},
    "/films.html": "text/html", "/city/recordings.js": "text/javascript", "/city/films.css": "text/css",
    "/city/films.js": "text/javascript", **{f"/videos/{film}.jpg": "image/jpeg" for film in FILMS},
    **{f"/videos/{film}.webp": "image/webp" for film in FILMS},
    "/telemetry.html": "text/html", "/telemetry.css": "text/css",
    "/telemetry.js": "text/javascript", "/results/telemetry/windows.js": "text/javascript",
    **{f"/icons/{icon}.svg": "image/svg+xml" for icon in (
        "arrow-left", "download", "folder-open", "locate-fixed", "pause", "play",
        "step-back", "step-forward")},
}


class APIError(ValueError):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def _object(value, allowed, required=()):
    if not isinstance(value, dict) or set(value) - set(allowed) or set(required) - set(value):
        raise APIError("请求字段缺失或包含不支持的字段")
    return value


def _finite(value):
    try:
        valid = type(value) in (int, float) and math.isfinite(value)
    except OverflowError:
        valid = False
    if not valid:
        raise APIError("地图坐标和半径必须是有限数字")
    return float(value)


def validate_map(value):
    _object(value, ("start", "goal", "static_circles", "moving_circles"),
            ("start", "goal", "static_circles"))
    # The map size remains the existing environment's fixed physical extent.
    size = float(World.MAP_SIZE)
    result = {}
    for name in ("start", "goal"):
        point = value[name]
        if not isinstance(point, list) or len(point) != 2:
            raise APIError("起点和终点必须是 [x, y]")
        point = [_finite(v) for v in point]
        if any(v < 0 or v > size for v in point):
            raise APIError("起点或终点超出地图边界")
        result[name] = point
    if math.dist(result["start"], result["goal"]) <= 500:
        raise APIError("起终点距离必须大于 500 米的到达判定半径")
    circles = value["static_circles"]
    if not isinstance(circles, list) or len(circles) > 20:
        raise APIError("静态圆形禁飞区最多 20 个")
    result["static_circles"] = []
    for circle in circles:
        if not isinstance(circle, list) or len(circle) != 3:
            raise APIError("圆形禁飞区必须是 [x, y, radius]")
        x, y, radius = [_finite(v) for v in circle]
        if radius <= 0 or min(x - radius, y - radius) < 0 or max(x + radius, y + radius) > size:
            raise APIError("禁飞区半径必须为正，整个圆必须位于地图内")
        if any(math.dist(point, (x, y)) <= radius for point in (result["start"], result["goal"])):
            raise APIError("起点或终点不能位于禁飞区内或其边界上")
        result["static_circles"].append([x, y, radius])
    moving = value.get("moving_circles", [])
    if not isinstance(moving, list) or len(moving) > 10:
        raise APIError("移动禁飞区最多 10 个")
    result["moving_circles"] = []
    for row in moving:
        if not isinstance(row, list) or len(row) != 6:
            raise APIError("移动禁飞区必须是 [x1, y1, x2, y2, radius, speed]")
        x1, y1, x2, y2, radius, speed = [_finite(v) for v in row]
        if radius <= 0 or not 0 < speed <= 500:
            raise APIError("移动禁飞区半径和速度必须为正，速度不超过 500 米/秒")
        if math.dist((x1, y1), (x2, y2)) < speed * World.DT:
            raise APIError("移动禁飞区的路线不得短于单步移动距离")
        if (min(x1, x2) < radius or max(x1, x2) > size - radius
                or min(y1, y2) < radius or max(y1, y2) > size - radius):
            raise APIError("移动禁飞区的整条路径必须位于地图内")
        if any(math.dist(point, (x1, y1)) <= radius or math.dist(point, (x2, y2)) <= radius
               for point in (result["start"], result["goal"])):
            raise APIError("移动禁飞区端点不能覆盖起点或终点")
        result["moving_circles"].append([x1, y1, x2, y2, radius, speed])
    return result


def _controller(value):
    _object(value, ("controller", "mode", "training_seed"), ("controller",))
    controller, mode = value["controller"], value.get("mode", "baseline")
    training_seed = value.get("training_seed", 0)
    if not isinstance(controller, str) or controller not in CONTROLLERS:
        raise APIError("不支持的控制器")
    if not isinstance(mode, str) or mode not in MODES:
        raise APIError("观测模式必须为 baseline 或 risk")
    if type(training_seed) is not int or training_seed not in (0, 1, 2):
        raise APIError("训练种子必须为 0、1 或 2")
    return dict(controller=controller, mode=mode, training_seed=training_seed)


def validate_request(value, compare=False):
    allowed = ("seed", "custom_map", "controllers") if compare else (
        "seed", "custom_map", "controller", "mode", "training_seed")
    _object(value, allowed, ("seed", "controllers" if compare else "controller"))
    seed = value["seed"]
    if type(seed) is not int or not 0 <= seed <= MAX_SEED:
        raise APIError(f"场景种子必须是 0 至 {MAX_SEED} 的整数")
    if compare:
        choices = value["controllers"]
        if not isinstance(choices, list) or len(choices) != 2:
            raise APIError("对比必须选择两个控制器")
        controllers = [_controller(choice) for choice in choices]
    else:
        controllers = [_controller({k: value[k] for k in ("controller", "mode", "training_seed") if k in value})]
    custom = value.get("custom_map")
    return dict(seed=seed, controllers=controllers,
                custom_map=validate_map(custom) if custom is not None else None)


def _sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _no_duplicates(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate JSON key")
        result[key] = value
    return result


def _reject_constant(value):
    raise ValueError("non-finite JSON constant")


def _read_json(path):
    return json.loads(path.read_text(encoding="utf-8"), parse_constant=_reject_constant,
                      object_pairs_hook=_no_duplicates)


class PlanningApp:
    def __init__(self, *, data_root=None, model_root=None, study_path=None):
        self.data_root = Path(data_root if data_root is not None else ROOT / "runs" / "planning-app").resolve()
        self.data_root.mkdir(parents=True, exist_ok=True)
        self.model_root = Path(model_root).resolve() if model_root is not None else None
        self.study_path = Path(study_path if study_path is not None else ROOT / "docs/results/quality-v2/viewer.json")
        self.simulation_lock = threading.Lock()

    def _model_info(self, mode, seed):
        if self.model_root is None:
            raise APIError("尚未配置模型目录；可使用几何控制器", 422)
        folder = self.model_root / f"{mode}-seed{seed}"
        try:
            configuration = _read_json(folder / "config.json")
            if (configuration["training"]["mode"] != mode or configuration["training"]["seed"] != seed
                    or configuration["observation_dim"] != (12 if mode == "baseline" else 69)
                    or configuration.get("status") != "complete"):
                raise ValueError("metadata mismatch")
            hashes = dict(config_sha256=_sha256(folder / "config.json"),
                          policy_sha256=_sha256(folder / "policy.zip"),
                          normalization_sha256=_sha256(folder / "vecnormalize.pkl"))
            if (hashes["policy_sha256"] != configuration["checkpoint_sha256"] or
                    hashes["normalization_sha256"] != configuration["normalization_sha256"]):
                raise ValueError("checksum mismatch")
        except (OSError, ValueError, KeyError, TypeError) as error:
            raise APIError("模型文件缺失、摘要校验失败或配置与模式不匹配", 422) from error
        return dict(mode=mode, training_seed=seed, available=True, checksums=hashes)

    def availability(self):
        models = []
        if self.model_root is not None:
            for mode in MODES:
                for seed in (0, 1, 2):
                    try:
                        models.append(self._model_info(mode, seed))
                    except APIError as error:
                        models.append(dict(mode=mode, training_seed=seed, available=False, error=str(error)))
        return dict(models_configured=self.model_root is not None, available_models=models,
                    controllers=[dict(id=name, label=label, requires_model=name.startswith("ppo"))
                                 for name, label in CONTROLLERS.items()],
                    seed_min=0, seed_max=MAX_SEED, map_size=World.MAP_SIZE,
                    limits=dict(max_body_bytes=MAX_BODY, max_static_circles=20, max_moving_circles=10, max_steps=World.LIMIT),
                    busy=self.simulation_lock.locked())

    def _run(self, choice, seed, custom):
        controller, mode = choice["controller"], choice["mode"]
        training_seed = choice["training_seed"] if controller.startswith("ppo") else -1
        model, normalizer, model_info = None, None, None
        try:
            if controller.startswith("ppo"):
                model_info = self._model_info(mode, training_seed)
                import torch
                from stable_baselines3 import PPO
                from stable_baselines3.common.vec_env import DummyVecEnv, VecNormalize
                torch.set_num_threads(1)
                folder = self.model_root / f"{mode}-seed{training_seed}"
                normalizer = VecNormalize.load(folder / "vecnormalize.pkl",
                    DummyVecEnv([lambda: RiskNavEnv(observation_mode=mode)]))
                normalizer.training, normalizer.norm_reward = False, False
                model = PPO.load(folder / "policy.zip", device="cpu")
                expected = (12,) if mode == "baseline" else (69,)
                if model.observation_space.shape != expected or normalizer.observation_space.shape != expected:
                    raise APIError("模型或归一化器的观测维数不匹配", 422)
            metrics, replay = quality.episode(controller, seed, model=model, normalizer=normalizer,
                mode=mode, training_seed=training_seed, capture=True, custom_map=custom)
        finally:
            if normalizer is not None:
                normalizer.close()
        replay["label"] = CONTROLLERS[controller]
        replay["dt"], replay["speed_m_s"] = float(World.DT), float(World.UAV_SPEED)
        for index, frame in enumerate(replay["frames"]):
            x, y, size = frame["x"], frame["y"], replay["map_size"]
            clearances = [x, y, size - x, size - y]
            clearances.extend(math.hypot(o["x"] - x, o["y"] - y) - o["radius"]
                              for o in frame["obstacles"] if o["kind"] in ("static_nfz", "dynamic_nfz"))
            frame["net_clearance"] = min(clearances)
            frame["time_s"] = frame["step"] * replay["dt"]
            frame["state"] = metrics["reason"] if index == len(replay["frames"]) - 1 else "flying" if index else "ready"
        metrics["initial_distance_m"] = math.dist(replay["start"], replay["goal"])
        return dict(metrics=metrics, replay=replay, model=model_info)

    def simulate(self, value, compare=False):
        request = validate_request(value, compare)
        if not self.simulation_lock.acquire(blocking=False):
            raise APIError("已有仿真正在运行，请稍后重试", 409)
        try:
            # Validate both models before starting either side of a comparison.
            for choice in request["controllers"]:
                if choice["controller"].startswith("ppo"):
                    self._model_info(choice["mode"], choice["training_seed"])
            runs = [self._run(choice, request["seed"], request["custom_map"]) for choice in request["controllers"]]
            result = dict(schema_version=1, id=uuid.uuid4().hex,
                          created_at=datetime.now(timezone.utc).isoformat(),
                          kind="comparison" if compare else "simulation", request=request, runs=runs)
            encoded = json.dumps(result, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
            target = self.data_root / (result["id"] + ".json")
            temporary = target.with_suffix(".tmp")
            temporary.write_text(encoded, encoding="utf-8")
            temporary.replace(target)
            return result
        finally:
            self.simulation_lock.release()

    def session(self, session_id):
        if not SESSION_ID.fullmatch(session_id):
            raise APIError("会话不存在", 404)
        path = self.data_root / (session_id + ".json")
        if path.resolve().parent != self.data_root or not path.is_file():
            raise APIError("会话不存在", 404)
        try:
            result = _read_json(path)
            if result["id"] != session_id:
                raise ValueError("session ID mismatch")
            return result
        except (OSError, ValueError, KeyError, TypeError) as error:
            raise APIError("会话文件无法读取", 422) from error

    def history(self):
        sessions = []
        paths = sorted(self.data_root.glob("*.json"), key=lambda path: path.stat().st_mtime, reverse=True)
        for path in paths[:200]:
            if not SESSION_ID.fullmatch(path.stem):
                continue
            try:
                item = self.session(path.stem)
                sessions.append(dict(id=item["id"], created_at=item["created_at"], kind=item["kind"],
                    seed=item["request"]["seed"], custom_map=item["request"]["custom_map"] is not None,
                    runs=[dict(label=r["replay"]["label"], controller=r["metrics"]["controller"],
                               mode=r["metrics"]["mode"], reason=r["metrics"]["reason"]) for r in item["runs"]]))
            except (APIError, KeyError, TypeError):
                continue
        return dict(sessions=sessions, limit=200)

    def study(self):
        try:
            viewer = _read_json(self.study_path)
            if not isinstance(viewer, dict) or not isinstance(viewer.get("study"), dict):
                raise ValueError("invalid study")
            records = self.study_path.with_name("episodes.json")
            if records.is_file():
                rows = _read_json(records)
                for replay in viewer.get("replays", []):
                    replay["metrics"] = next((row for row in rows if row["eval_seed"] == replay["seed"]
                        and row["controller"] == replay["controller"] and row["mode"] == replay["mode"]
                        and row["training_seed"] == replay["training_seed"]), None)
            paired = self.study_path.parent.parent / "paired"
            if (paired / "paired-cases.json").exists() and (paired / "analysis.json").exists():
                viewer["cases"] = _read_json(paired / "paired-cases.json")
                viewer["paired"] = _read_json(paired / "analysis.json")
            return dict(available=True, viewer=viewer)
        except (OSError, ValueError):
            return dict(available=False, viewer=None, message="研究结果尚未发布，实时仿真已就绪")


def create_server(app, port=8792, host="127.0.0.1"):
    if host != "127.0.0.1":
        raise ValueError("The planning service binds only to 127.0.0.1")

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.0"

        def setup(self):
            super().setup()
            self.connection.settimeout(20)

        def _reply(self, status, payload, content_type="application/json", download=None):
            if content_type == "application/json":
                payload = json.dumps(payload, ensure_ascii=False, allow_nan=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", content_type if content_type.startswith("image/") else content_type + "; charset=utf-8")
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'")
            if download:
                self.send_header("Content-Disposition", f'attachment; filename="{download}.json"')
            self.end_headers()
            self.wfile.write(payload)

        def _host_allowed(self):
            port = self.server.server_port
            return self.headers.get("Host") in (f"127.0.0.1:{port}", f"localhost:{port}")

        def _film(self, path):
            file = ROOT / "docs" / path[1:]
            if not file.is_file():
                raise APIError("未找到录像", 404)
            length = file.stat().st_size
            start, end = 0, length-1
            requested = self.headers.get("Range")
            if requested is not None:
                match = re.fullmatch(r"bytes=([0-9]{0,18})-([0-9]{0,18})", requested.strip())
                if match:
                    first, last = match.groups()
                    if first:
                        start, end = int(first), min(int(last), end) if last else end
                    else:
                        start = max(0, length-int(last or 0))
                if not match or start > end:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{length}")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
            self.send_response(206 if requested is not None else 200)
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Type", "video/mp4")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Length", str(end-start+1))
            if requested is not None:
                self.send_header("Content-Range", f"bytes {start}-{end}/{length}")
            self.end_headers()
            with file.open("rb") as stream:
                stream.seek(start)
                while start <= end:
                    data = stream.read(min(256*1024, end-start+1))
                    if not data:
                        break
                    self.wfile.write(data)
                    start += len(data)

        def _dispatch(self, post=False):
            try:
                if not self._host_allowed():
                    raise APIError("仅允许本机访问", 403)
                path = urlsplit(self.path).path
                if post:
                    origin = self.headers.get("Origin")
                    if origin and origin not in (f"http://127.0.0.1:{self.server.server_port}",
                                                  f"http://localhost:{self.server.server_port}"):
                        raise APIError("不允许跨站请求", 403)
                    if path not in ("/api/simulate", "/api/compare"):
                        raise APIError("接口不存在", 404)
                    if self.headers.get("Transfer-Encoding"):
                        raise APIError("不支持分块请求")
                    if self.headers.get_content_type() != "application/json":
                        raise APIError("请求必须使用 application/json", 415)
                    try:
                        length = int(self.headers.get("Content-Length", "-1"))
                    except ValueError as error:
                        raise APIError("无效的请求长度") from error
                    if length > MAX_BODY:
                        raise APIError("请求超过 64 KiB", 413)
                    if length < 1:
                        raise APIError("请求正文为空")
                    body = self.rfile.read(length)
                    if len(body) != length:
                        raise APIError("请求正文不完整")
                    try:
                        value = json.loads(body, parse_constant=_reject_constant, object_pairs_hook=_no_duplicates)
                    except (ValueError, UnicodeError, RecursionError) as error:
                        raise APIError("请求不是有效的 JSON 对象") from error
                    self._reply(201, app.simulate(value, compare=path == "/api/compare"))
                elif path == "/":
                    self._reply(200, (ROOT / "docs/index.html").read_bytes(), "text/html")
                elif path in STATIC:
                    name, content_type = STATIC[path]
                    self._reply(200, (ROOT / "web" / name).read_bytes(), content_type)
                elif path in VIDEO_PATHS:
                    self._film(path)
                elif path in TELEMETRY_FILES:
                    self._reply(200, (ROOT / "docs" / path[1:]).read_bytes(), TELEMETRY_FILES[path])
                elif path == "/api/availability":
                    self._reply(200, app.availability())
                elif path == "/api/history":
                    self._reply(200, app.history())
                elif path == "/api/study":
                    self._reply(200, app.study())
                elif path.startswith("/api/sessions/") or path.startswith("/api/export/"):
                    session_id = path.rsplit("/", 1)[-1]
                    prefix = "/api/export/" if path.startswith("/api/export/") else "/api/sessions/"
                    if path != prefix + session_id:
                        raise APIError("会话不存在", 404)
                    self._reply(200, app.session(session_id), download=session_id if prefix == "/api/export/" else None)
                else:
                    raise APIError("页面或接口不存在", 404)
            except APIError as error:
                self._reply(error.status, dict(error=str(error)))
            except (BrokenPipeError, ConnectionResetError, TimeoutError):
                return
            except Exception as error:
                print(f"Planning request failed: {type(error).__name__}: {error}", flush=True)
                self._reply(500, dict(error="仿真或文件读取失败，请查看服务日志"))

        def do_GET(self):
            self._dispatch()

        def do_POST(self):
            self._dispatch(post=True)

    return ThreadingHTTPServer((host, port), Handler)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8792)
    parser.add_argument("--model-root", type=Path, default=ROOT / "models" if (ROOT / "models").is_dir() else None,
                        help="Trusted directory containing baseline-seed0 etc.; defaults to bundled models/ when present")
    parser.add_argument("--data-root", type=Path, default=ROOT / "runs" / "planning-app")
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("port must be between 1 and 65535")
    app = PlanningApp(data_root=args.data_root, model_root=args.model_root)
    server = create_server(app, port=args.port)
    print(f"UAV planning workbench: http://127.0.0.1:{args.port}", flush=True)
    print(f"Models: {args.model_root if args.model_root else 'not configured; geometry controllers ready'}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
