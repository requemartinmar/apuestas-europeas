import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from build_dataset import build_alias_map, build_dataset, include_datahub_season, team_identity, ALIAS_MAP_CONFLICTS


def row(mid, day, home, away, hg, ag, league="E0", season="2026/27", shots=10):
    return {
        "id": mid, "league_code": league, "league_name": "Premier League",
        "season": season, "match_date": day, "kickoff_time": "15:00:00",
        "home_team": home, "away_team": away, "home_goals": hg, "away_goals": ag,
        "home_shots": shots, "away_shots": shots + 1,
        "home_shots_on_target": 4, "away_shots_on_target": 5,
        "home_corners": 3, "away_corners": 4,
        "home_yellow": 1, "away_yellow": 2, "home_red": 0, "away_red": 0,
        "home_fouls": 11, "away_fouls": 13,
    }


class DatasetBuilderTests(unittest.TestCase):
    def test_same_day_fixtures_do_not_leak_into_each_other(self):
        rows = [
            row(1, "2026-08-01", "A", "B", 1, 0),
            row(2, "2026-08-08", "A", "C", 2, 1),
            row(3, "2026-08-08", "B", "A", 0, 3),
            row(4, "2026-08-15", "A", "B", 1, 1),
        ]
        dataset, _ = build_dataset(rows)
        same_day = [item for item in dataset if item["match_date"] == "2026-08-08"]
        self.assertEqual(len(same_day), 2)
        self.assertEqual([item["home_last5_n_games"] for item in same_day], [1, 1])
        later = next(item for item in dataset if item["match_id_source"] == 4)
        self.assertEqual(later["home_last5_n_games"], 3)
        self.assertEqual(later["home_last5_goals_for_avg"], 2)

    def test_aliases_join_team_history_without_cross_competition_leakage(self):
        rows = [
            row(1, "2026-08-01", "Man City", "Arsenal", 2, 0),
            row(2, "2026-08-08", "Manchester City", "Chelsea", 1, 0),
        ]
        aliases = {
            ("E0", "mancity"): "501",
            ("E0", "manchestercity"): "501",
        }
        dataset, _ = build_dataset(rows, aliases)
        target = next(item for item in dataset if item["match_id_source"] == 2)
        self.assertEqual(target["home_last5_n_games"], 1)
        self.assertEqual(target["home_last5_goals_for_avg"], 2)


    def test_normalized_aliases_join_accents_and_punctuation(self):
        rows = [
            row(1, "2026-08-01", "Atlético de Madrid", "Sevilla FC", 2, 0, league="SP1"),
            row(2, "2026-08-08", "Atletico de Madrid", "Valencia", 1, 0, league="SP1"),
        ]
        aliases = {("SP1", "athmadrid"): "900"}
        dataset, _ = build_dataset(rows, aliases)
        target = next(item for item in dataset if item["match_id_source"] == 2)
        self.assertEqual(target["home_last5_n_games"], 1)

    def test_fouls_are_kept_as_an_independent_statistic(self):
        rows = [row(1, "2026-08-01", "A", "B", 1, 0), row(2, "2026-08-08", "A", "C", 1, 1)]
        dataset, _ = build_dataset(rows)
        target = next(item for item in dataset if item["match_id_source"] == 2)
        self.assertEqual(target["home_last5_fouls_avg"], 11)
        self.assertEqual(target["home_last5_fouls_n"], 1)

    def test_datahub_season_filter_uses_supabase_coverage_per_league(self):
        self.assertTrue(include_datahub_season("E0", "2023/24"))
        self.assertFalse(include_datahub_season("E0", "2024/25"))
        self.assertTrue(include_datahub_season("F1", "2024/25"))
        self.assertTrue(include_datahub_season("F1", "2025/26"))
        self.assertFalse(include_datahub_season("F1", "2026/27"))
        self.assertFalse(include_datahub_season("CL", "2023/24"))
        self.assertFalse(include_datahub_season("F1", "unknown"))

    def test_manifest_alias_coverage_uses_normalized_team_names(self):
        rows = [
            row(1, "2026-08-01", "Atlético de Madrid", "Sevilla FC", 2, 0, league="SP1"),
        ]
        aliases = {("SP1", "athmadrid"): "900"}
        _, manifest = build_dataset(rows, aliases)
        coverage = manifest["team_alias_coverage_by_competition"]["SP1"]
        self.assertEqual(coverage["mapped_teams"], 1)
        self.assertIn("Sevilla FC", coverage["unmapped_teams"])
        self.assertNotIn("Atlético de Madrid", coverage["unmapped_teams"])

    def test_audited_team_name_overrides_resolve_to_existing_alias_ids(self):
        rows = [
            row(1, "2026-08-01", "Manchester City", "A", 2, 0, league="E0"),
            row(2, "2026-08-08", "Man City", "Chelsea", 1, 0, league="E0"),
        ]
        aliases = {("E0", "mancity"): "501"}
        dataset, _ = build_dataset(rows, aliases)
        target = next(item for item in dataset if item["match_id_source"] == 2)
        self.assertEqual(target["home_last5_n_games"], 1)
        self.assertEqual(target["home_last5_goals_for_avg"], 2)

    def test_manual_aliases_join_variants_without_database_aliases(self):
        self.assertEqual(team_identity("F1", "Paris SG", {}), team_identity("F1", "Paris Saint-Germain", {}))
        self.assertEqual(team_identity("UNL", "Turkey", {}), team_identity("UNL", "Türkiye", {}))
        self.assertEqual(team_identity("UNL", "Czech Republic", {}), team_identity("UNL", "Czechia", {}))

    def test_database_alias_rows_and_source_names_share_the_same_canonical_key(self):
        alias_rows = [
            {"hist_league": "SP1", "hist_team": "Atlético de Madrid", "equipo_id": 900},
            {"hist_league": "SP1", "hist_team": "Sevilla FC", "equipo_id": 901},
        ]
        aliases, conflicts = build_alias_map(alias_rows)
        self.assertEqual(conflicts, {})
        self.assertEqual(aliases[("SP1", "athmadrid")], "900")
        self.assertEqual(team_identity("SP1", "Club Atlético de Madrid", aliases), "id:900")

    def test_conflicting_alias_ids_are_not_merged(self):
        alias_rows = [
            {"hist_league": "E0", "hist_team": "Man City", "equipo_id": 501},
            {"hist_league": "E0", "hist_team": "Manchester City", "equipo_id": 999},
        ]
        aliases, conflicts = build_alias_map(alias_rows)
        self.assertNotIn(("E0", "mancity"), aliases)
        self.assertEqual(conflicts[("E0", "mancity")], ["501", "999"])
        old = dict(ALIAS_MAP_CONFLICTS)
        def restore_conflicts():
            ALIAS_MAP_CONFLICTS.clear()
            ALIAS_MAP_CONFLICTS.update(old)
        self.addCleanup(restore_conflicts)
        ALIAS_MAP_CONFLICTS.clear()
        ALIAS_MAP_CONFLICTS.update(conflicts)
        self.assertEqual(team_identity("E0", "Man City", aliases), "name:mancity")
        self.assertEqual(team_identity("E0", "Manchester City", aliases), "name:manchestercity")

    def test_competitions_are_isolated(self):
        rows = [
            row(1, "2026-08-01", "A", "B", 3, 0, league="E0"),
            row(2, "2026-08-08", "A", "C", 1, 1, league="SP1"),
        ]
        dataset, _ = build_dataset(rows)
        target = next(item for item in dataset if item["match_id_source"] == 2)
        self.assertEqual(target["home_last5_n_games"], 0)

    def test_missing_stats_remain_null_and_have_zero_metric_sample(self):
        first = row(1, "2026-08-01", "A", "B", 1, 0)
        first["home_shots"] = None
        target = row(2, "2026-08-08", "A", "C", 1, 1)
        dataset, _ = build_dataset([first, target])
        second = next(item for item in dataset if item["match_id_source"] == 2)
        self.assertIsNone(second["home_last5_shots_avg"])
        self.assertEqual(second["home_last5_shots_n"], 0)

    def test_duplicate_rows_are_not_double_counted(self):
        first = row(1, "2026-08-01", "A", "B", 1, 0)
        duplicate = dict(first)
        duplicate["id"] = 99
        dataset, manifest = build_dataset([first, duplicate])
        self.assertEqual(len(dataset), 1)
        self.assertEqual(manifest["duplicate_rows_ignored"], 1)
        self.assertEqual(manifest["conflicting_duplicate_keys"], 0)

    def test_conflicting_duplicate_fixture_is_excluded(self):
        first = row(1, "2026-08-01", "A", "B", 1, 0)
        conflict = dict(first)
        conflict["id"] = 2
        conflict["home_goals"] = 4
        dataset, manifest = build_dataset([first, conflict])
        self.assertEqual(dataset, [])
        self.assertEqual(manifest["conflicting_duplicate_keys"], 1)
        self.assertEqual(manifest["conflicting_matches_excluded"], 1)


if __name__ == "__main__":
    unittest.main()
