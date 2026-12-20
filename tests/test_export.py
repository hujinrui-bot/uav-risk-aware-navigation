import json
from pathlib import Path
import tempfile
import unittest

from risknav.export import export_results


class ExportTests(unittest.TestCase):
    def test_portable_export_strips_local_paths_and_excludes_weights(self):
        with tempfile.TemporaryDirectory(prefix="test-export-", dir=Path(__file__).resolve().parents[1]) as tmp:
            root = Path(tmp)
            source = root / "source"
            evaluation = source / "risk-seed0" / "eval-raw"
            evaluation.mkdir(parents=True)
            (source / "episodes.json").write_text("[]", encoding="utf-8")
            (evaluation / "config.json").write_text(json.dumps({
                "training_run": "C:\\Users\\example\\private\\risk-seed0",
                "upstream_url": "https://github.com/0324Lw/PPO-UAV-Path-Planning",
                "provenance": {"source_sha256": {"risknav\\safety.py": "abc"}},
                "checkpoint_sha256": "retained"}), encoding="utf-8")
            (source / "risk-seed0" / "policy.zip").write_bytes(b"private weights")
            (source / "risk-seed0" / "vecnormalize.pkl").write_bytes(b"private pickle")
            export_results(source, root / "export")
            output = root / "export"
            config = json.loads((output / "risk-seed0" / "eval-raw" / "config.json").read_text())
            self.assertEqual(config["training_run"], "..")
            self.assertEqual(config["checkpoint_sha256"], "retained")
            self.assertIn("risknav/safety.py", config["provenance"]["source_sha256"])
            self.assertFalse(list(output.rglob("*.zip")))
            self.assertFalse(list(output.rglob("*.pkl")))
            self.assertTrue((output / "episodes.json").exists())
            self.assertTrue((output / "artifact_manifest.json").exists())
            with self.assertRaises(FileExistsError):
                export_results(source, output)


if __name__ == "__main__":
    unittest.main()
