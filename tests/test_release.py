"""Check the archived study, the six published checkpoints, and one live pair."""
import hashlib
import json
from pathlib import Path
import tempfile
import unittest

from risknav.service import PlanningApp
from risknav.comparisons import paired_statistics, verify_episodes


ROOT = Path(__file__).resolve().parents[1]


def read(name):
    return json.loads((ROOT / name).read_text(encoding="utf-8"))


class ArchiveTests(unittest.TestCase):
    def test_study_checksums_and_pairings(self):
        manifest = read("docs/results/quality-v2/manifest.json")
        for item in manifest["files"]:
            with self.subTest(name=item["path"]):
                data = (ROOT/item["path"]).read_bytes()
                self.assertEqual(len(data), item["bytes"])
                self.assertEqual(hashlib.sha256(data).hexdigest(), item["sha256"])
        rows = read("docs/results/quality-v2/episodes.json")
        self.assertEqual(len(rows), 840)
        self.assertEqual(sorted({row["eval_seed"] for row in rows}), list(range(40000,40040)))
        analysis = read("docs/results/paired/analysis.json")
        for mode, estimate in zip(("baseline", "risk"), analysis["estimates"], strict=True):
            self.assertEqual(paired_statistics(rows, mode), estimate)

    def test_checkpoint_can_recompute_illustrative_pair(self):
        cases = read("docs/results/paired/paired-cases.json")
        self.assertEqual(len(cases), 3)
        with tempfile.TemporaryDirectory() as root:
            app = PlanningApp(data_root=root, model_root=ROOT / "models")
            self.assertEqual(sum(m["available"] for m in app.availability()["available_models"]),6)
            result = app.simulate(cases[0]["request"], compare=True)
        saved = [r["metrics"] for r in cases[0]["runs"]]
        live = [r["metrics"] for r in result["runs"]]
        self.assertEqual([r["reason"] for r in live], ["collision", "goal_reached"])
        self.assertEqual([r["steps"] for r in live], [88, 234])
        # Different CPU kernels can perturb deterministic action decimals.
        for a, b in zip(saved, live):
            self.assertEqual(a["interventions"], b["interventions"])
            self.assertAlmostEqual(a["path_length_m"], b["path_length_m"], places=3)
        self.assertEqual(verify_episodes(saved, saved)["matched_episodes"], 2)
