"""Export a portable data-only study bundle; never include local model pickles."""

import json
from pathlib import Path
import re
import shutil

from .experiment import new_directory, save_json, sha256


ROOT_FILES = {"study_config.json", "episodes.json", "episodes.csv", "summary.json", "runtime.json",
              "RESULTS.md", "outcomes.png", "trajectories.png", "validation.json"}
EVALUATION_FILES = {"config.json", "episodes.json", "episodes.csv", "summary.json",
                    "first_scene.json", "first_trajectory.csv"}


def portable_metadata(value):
    if isinstance(value, dict):
        return {key.replace("\\", "/"): ".." if key == "training_run" else portable_metadata(item)
                for key, item in value.items()}
    if isinstance(value, list):
        return [portable_metadata(item) for item in value]
    return value


def export_results(source, output):
    source, output = Path(source).resolve(), Path(output).resolve()
    if source == output or source in output.parents:
        raise ValueError("export directory must be separate from the source study")
    output = new_directory(output)
    for path in sorted(source.rglob("*")):
        if not path.is_file():
            continue
        relative = path.relative_to(source)
        parts = relative.parts
        allowed = (len(parts) == 1 and path.name in ROOT_FILES
                   or len(parts) == 2 and "-seed" in parts[0]
                   and path.name in {"config.json", "training_episodes.jsonl"}
                   or len(parts) == 3 and "-seed" in parts[0]
                   and parts[1] in {"eval-raw", "eval-shield"} and path.name in EVALUATION_FILES)
        if not allowed:
            continue
        target = output / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        if path.suffix == ".json":
            metadata = portable_metadata(json.loads(path.read_text(encoding="utf-8")))
            serialized = json.dumps(metadata, ensure_ascii=False)
            if re.search(r"\b[A-Za-z]:[\\/]|/(?:Users|home|tmp)/", serialized):
                raise ValueError(f"absolute local path remains in {relative}")
            save_json(target, metadata)
        else:
            shutil.copyfile(path, target)
    (output / "EXPORT.md").write_text(
        "# 可公开复核的实验数据\n\n"
        "源项目：https://github.com/0324Lw/PPO-UAV-Path-Planning 。原始归属见项目文档。\n\n"
        "此目录包含正式研究的轻量配置、逐回合结果和图表；不包含模型、pickle、虚拟环境或本机绝对路径。\n"
        "评估配置的 training_run 使用相对路径 ..；策略及归一化文件哈希保留用于核对。\n"
        "源码哈希记录训练时版本；导出工具在研究后添加，不改变训练或评估数据。\n"
        "运行根目录 README 中的 study 和 report 命令可重新训练与作图；训练种子为 0/1/2，评估为 10000–10019。\n"
        "RESULTS.md 报告跨训练种子均值及样本标准差；不能据小样本零事故声称安全保证。\n",
        encoding="utf-8")
    files = [{"path": path.relative_to(output).as_posix(), "bytes": path.stat().st_size,
              "sha256": sha256(path)} for path in sorted(output.rglob("*")) if path.is_file()]
    save_json(output / "artifact_manifest.json", {"files": files, "file_count": len(files),
              "models_included": False, "absolute_training_paths_removed": True})
    return output
