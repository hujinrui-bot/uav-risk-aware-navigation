import json
from pathlib import Path
import unittest

from risknav.comparisons import paired_statistics, verify_episodes

ROOT = Path(__file__).resolve().parents[1]


class ComparisonTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = json.loads((ROOT / "docs/results/quality-v2/episodes.json").read_text(encoding="utf-8"))

    def test_comparisons_use_each_shared_map_as_a_block(self):
        result = paired_statistics(self.rows, "baseline")
        self.assertEqual(result["maps"], 40)
        self.assertEqual(result["pairs"], 120)
        self.assertEqual(result["rescued"] - result["regressed"], 53)
        self.assertAlmostEqual(result["difference"], 53/120)
        self.assertEqual(sum(result["transitions"].values()), 120)
        self.assertLess(result["ci95"][0], result["difference"])
        self.assertGreater(result["ci95"][1], result["difference"])
        self.assertEqual(paired_statistics(list(reversed(self.rows)), "baseline"), result)

    def test_missing_or_duplicate_evaluations_are_not_paired(self):
        sample = next(row for row in self.rows if row["mode"] == "risk" and row["controller"] == "ppo")
        for rows in (self.rows + [sample], [row for row in self.rows if row is not sample]):
            with self.assertRaises(ValueError):
                paired_statistics(rows, "risk")

    def test_recheck_matches_by_key_and_disregards_runtime_only(self):
        fresh = [dict(row, controller_seconds=0) for row in reversed(self.rows)]
        fresh[0]["reward"] += 1e-13
        result = verify_episodes(self.rows, fresh)
        self.assertEqual(result["matched_episodes"], 840)
        fresh[0]["steps"] += 1
        with self.assertRaises(ValueError):
            verify_episodes(self.rows, fresh)
