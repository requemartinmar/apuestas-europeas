import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from compare_poisson_snapshots import actual_result, norm, probability_snapshot, score_market


class SnapshotComparisonTests(unittest.TestCase):
    def test_normalizes_accents_and_punctuation(self):
        self.assertEqual(norm("VfB Stuttgart"), "vfb stuttgart".replace(" ", ""))
        self.assertEqual(norm("Bodø/Glimt"), "bodoglimt")

    def test_actual_result_uses_settled_score(self):
        result = actual_result({"actual_payload": {"home_goals": 2, "away_goals": 1}})
        self.assertEqual(result, ("H", 1, 1, 1))

    def test_multiclass_score_compares_same_outcomes(self):
        y = ["H", "D", "A"]
        candidate = [[0.05, 0.05, 0.90], [0.05, 0.90, 0.05], [0.90, 0.05, 0.05]]
        current = [[0.50, 0.20, 0.30], [0.30, 0.40, 0.30], [0.30, 0.20, 0.50]]
        report = score_market(y, candidate, current, "1x2")
        self.assertEqual(report["n"], 3)
        self.assertTrue(report["candidate_beats_poisson_v1"])

    def test_binary_score_compares_same_outcomes(self):
        report = score_market([1, 0, 1, 0], [0.9, 0.1, 0.8, 0.2], [0.6, 0.4, 0.6, 0.4], "btts")
        self.assertTrue(report["candidate_beats_poisson_v1"])

    def test_snapshot_probabilities_are_converted_from_percent(self):
        snap = {"prediction_payload": {"metrics": {
            "home_win_pct": 50, "draw_pct": 25, "away_win_pct": 25,
            "over_1_5_pct": 70, "over_2_5_pct": 50, "btts_pct": 40,
        }}}
        self.assertEqual(probability_snapshot(snap, "1x2").tolist(), [0.25, 0.25, 0.5])
        self.assertAlmostEqual(float(probability_snapshot(snap, "btts")[0]), 0.4)


if __name__ == "__main__":
    unittest.main()
