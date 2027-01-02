import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from audit_statsbomb import fixture_key, norm_team, normalize_season, compare


class StatsBombAuditTests(unittest.TestCase):
    def test_normalizes_competition_season(self):
        self.assertEqual(normalize_season("2020/2021"), "2020/21")

    def test_team_names_normalize_accents_and_punctuation(self):
        self.assertEqual(norm_team("Atlético de Madrid"), "atleticodemadrid")

    def test_aliases_are_used_only_within_competition(self):
        aliases = {("SP1", "atleticodemadrid"): "club-1"}
        row = {"league_code": "SP1", "season": "2020/21", "match_date": "2021-01-01",
               "home_team": "Atlético de Madrid", "away_team": "Sevilla"}
        other = dict(row, league_code="E0")
        self.assertEqual(fixture_key(row, aliases)[3], "id:club-1")
        self.assertEqual(fixture_key(other, aliases)[3], "name:atleticodemadrid")

    def test_compare_reports_exact_overlap_without_fuzzy_join(self):
        source = [{"league_code": "SP1", "season": "2020/21", "match_date": "2021-01-01",
                   "home_team": "Atlético de Madrid", "away_team": "Sevilla", "statsbomb_match_id": 7}]
        db = [{"league_code": "SP1", "season": "2020/21", "match_date": "2021-01-01",
               "home_team": "Atletico Madrid", "away_team": "Sevilla FC"}]
        report = compare(source, db, {})
        self.assertEqual(report["exact_fixture_overlap"], 0)
        aliases = {("SP1", "atleticodemadrid"): "1", ("SP1", "sevilla"): "2", ("SP1", "sevillafc"): "2"}
        report = compare(source, db, aliases)
        self.assertEqual(report["exact_fixture_overlap"], 1)


if __name__ == "__main__":
    unittest.main()
