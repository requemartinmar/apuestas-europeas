import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from statsbomb_open_data_audit import compare_with_supabase, match_key, normalize_season, summarize_events, summarize_lineups


class StatsBombAuditTests(unittest.TestCase):
    def test_statsbomb_season_label_is_normalized_for_matching(self):
        self.assertEqual(normalize_season("2020/2021"), "2020/21")
        aliases = {("SP1", "atleticodemadrid"): "club-1"}
        key = match_key({
            "league_code": "SP1", "season": "2020/2021", "match_date": "2021-01-01",
            "home_team": "Atlético de Madrid", "away_team": "Sevilla FC",
        }, aliases)
        self.assertEqual(key[:3], ("SP1", "2020/21", "2021-01-01"))
        self.assertEqual(key[3], "id:club-1")

    def test_event_summary_extracts_shots_xg_goals_fouls_cards_and_players(self):
        events = [
            {"type": {"name": "Shot"}, "player": {"id": 10}, "shot": {"statsbomb_xg": 0.4, "outcome": {"name": "Goal"}}},
            {"type": {"name": "Shot"}, "player": {"id": 11}, "shot": {"statsbomb_xg": 0.2, "outcome": {"name": "Saved"}}},
            {"type": {"name": "Foul Committed"}, "player": {"id": 12}, "foul_committed": {}},
            {"type": {"name": "Bad Behaviour"}, "player": {"id": 13}, "bad_behaviour": {"card": {"name": "Yellow Card"}}},
        ]
        result = summarize_events(events)
        self.assertEqual(result["shot_events"], 2)
        self.assertEqual(result["shots_with_xg"], 2)
        self.assertEqual(result["xg_sum"], 0.6)
        self.assertEqual(result["goal_shots"], 1)
        self.assertEqual(result["fouls_committed_events"], 1)
        self.assertEqual(result["card_events"], 1)
        self.assertEqual(result["unique_event_players"], 4)

    def test_lineup_summary_keeps_player_card_and_position_coverage(self):
        lineups = [
            {"lineup": [
                {"player_id": 1, "cards": [{"card_type": "Yellow Card"}], "positions": [{"position": "Forward"}]},
                {"player_id": 2, "cards": [], "positions": []},
            ]},
            {"lineup": [{"player_id": 3, "cards": [], "positions": [{"position": "Goalkeeper"}]}]},
        ]
        result = summarize_lineups(lineups)
        self.assertEqual(result["teams_with_lineups"], 2)
        self.assertEqual(result["players_in_lineups"], 3)
        self.assertEqual(result["players_with_cards"], 1)
        self.assertEqual(result["card_entries"], 1)
        self.assertEqual(result["players_with_minutes_intervals"], 2)

    def test_supabase_comparison_requires_exact_league_season_date_and_home_away(self):
        source = [{
            "league_code": "SP1", "season": "2020/2021", "match_date": "2020-10-31",
            "home_team": "Deportivo Alavés", "away_team": "Barcelona", "home_score": 1, "away_score": 1,
        }]
        db = [{
            "league_code": "SP1", "season": "2020/2021", "match_date": "2020-10-31",
            "home_team": "Deportivo Alaves", "away_team": "Barcelona", "home_goals": 1, "away_goals": 1,
        }]
        result = compare_with_supabase(source, db, {})
        self.assertEqual(result["exact_match_keys"], 1)
        self.assertEqual(result["score_conflicts"], 0)


if __name__ == "__main__":
    unittest.main()
