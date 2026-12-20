import json
from pathlib import Path
import tempfile
import unittest

import numpy as np

from risknav.experiment import TrainConfig, aggregate, evaluate, train, validate_seed_split


ROOT = Path(__file__).resolve().parents[1]


class StudyTests(unittest.TestCase):
    def test_held_out_seeds_cannot_overlap_or_repeat(self):
        for training, evaluation in (([0, 1], [1, 10000]), ([0], [10000, 10000])):
            with self.assertRaises(ValueError):
                validate_seed_split(training, evaluation)
        validate_seed_split([0, 1, 2], list(range(10000, 10020)))

    def test_aggregation_uses_training_seed_means_and_separates_filter(self):
        rows = [dict(mode="risk", shield=shield, training_seed=seed, success=value,
                     obstacle_collision=1 - value, boundary_collision=0, timeout=0,
                     reward=0., steps=10, interventions=2 if shield else 0,
                     infeasible_steps=0, path_length_m=1000., threat_fraction=0.,
                     minimum_swept_hard_clearance_m=5., path_efficiency=None)
                for shield, seed, value in ((False, 0, 1), (False, 1, 0),
                                            (False, 1, 0), (True, 0, 1))]
        groups = aggregate(rows)
        unfiltered = next(g for g in groups if not g["shield"])
        filtered = next(g for g in groups if g["shield"])
        self.assertAlmostEqual(unfiltered["metrics"]["success"]["mean"], .5)
        self.assertAlmostEqual(unfiltered["metrics"]["success"]["std"], np.sqrt(.5))
        self.assertEqual(filtered["metrics"]["intervention_rate"]["mean"], .2)
        self.assertIsNone(filtered["metrics"]["success"]["std"])

    def test_real_sb3_save_reload_and_paired_evaluation_are_reproducible(self):
        with tempfile.TemporaryDirectory(prefix="test-risknav-", dir=ROOT) as tmp:
            root = Path(tmp)
            run = root / "train"
            train(run, TrainConfig(mode="risk", seed=4, timesteps=32, rollout_steps=32,
                                   batch_size=16, epochs=1, checkpoint_freq=16))
            self.assertTrue((run / "policy.zip").exists())
            self.assertTrue((run / "vecnormalize.pkl").exists())
            self.assertTrue(any((run / "checkpoints").glob("*.zip")))
            config = json.loads((run / "config.json").read_text(encoding="utf-8"))
            self.assertEqual(config["actual_timesteps"], 32)
            self.assertEqual(config["observation_dim"], 69)
            training_rows = [json.loads(line) for line in
                             (run / "training_episodes.jsonl").read_text().splitlines()]
            self.assertEqual(sum(row["steps"] for row in training_rows), 32)
            first = evaluate(run, root / "eval1", [10000], shield=False)
            second = evaluate(run, root / "eval2", [10000], shield=False)
            self.assertEqual(first, second)
            self.assertEqual(first[0]["eval_seed"], 10000)
            self.assertEqual(first[0]["interventions"], 0)
            filtered = evaluate(run, root / "filtered", [10000], shield=True)
            self.assertTrue(filtered[0]["shield"])
            self.assertTrue((root / "filtered" / "episodes.csv").exists())
            with self.assertRaises(ValueError):
                evaluate(run, root / "leaked", [4])
            with self.assertRaises(FileExistsError):
                train(run, TrainConfig(timesteps=32, rollout_steps=32, batch_size=16))

    def test_training_budget_rejects_silent_sb3_rollout_rounding(self):
        with self.assertRaises(ValueError):
            TrainConfig(timesteps=33, rollout_steps=32, batch_size=16)


if __name__ == "__main__":
    unittest.main()
