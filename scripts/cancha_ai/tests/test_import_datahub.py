import sys
import unittest
from datetime import date
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import import_datahub

class ImportDataHubTests(unittest.TestCase):
    def test_season_codes(self):
        self.assertEqual(import_datahub.season_name("9394"),"1993/94")
        self.assertEqual(import_datahub.season_name("0001"),"2000/01")
        self.assertEqual(import_datahub.season_name("2627"),"2026/27")
    def test_normalization_and_alias(self):
        self.assertEqual(import_datahub.norm_team("Atlético de Madrid"),"atleticodemadrid")
        aliases={("SP1","atleticodemadrid"):"team-1"}
        row={"league_code":"SP1","season":"2025/26","match_date":"2025-08-01",
             "home_team":"Atlético de Madrid","away_team":"Real Madrid"}
        key=import_datahub.match_key(row,aliases)
        self.assertEqual(key[3],"id:team-1")
        self.assertEqual(key[4],"name:realmadrid")
    def test_parse_stats_and_skip_future(self):
        csv=("Date,HomeTeam,AwayTeam,FTHG,FTAG,FTR,HTHG,HTAG,HS,AS,HST,AST,HF,AF,HC,AC,HY,AY,HR,AR\n"
             "2025-08-01,Real Madrid,Barcelona,2,1,H,1,0,15,9,7,3,10,12,6,4,2,3,0,0\n"
             "2027-08-01,Team A,Team B,,,,,,,,,,,,,,,,,\n")
        rows,meta=import_datahub.parse_csv(csv,"datasets/la-liga/season-2526.csv",date(2026,1,1))
        self.assertEqual(len(rows),1)
        self.assertEqual(rows[0]["home_shots"],15)
        self.assertEqual(rows[0]["home_fouls"],10)
        self.assertEqual(rows[0]["home_corners"],6)
        self.assertEqual(meta["skipped"]["future_or_unplayed"],1)
    def test_missing_stats_stay_null(self):
        rows,_=import_datahub.parse_csv("Date,HomeTeam,AwayTeam,FTHG,FTAG,FTR\n2025-08-01,A,B,1,0,H\n",
            "datasets/premier-league/season-2526.csv",date(2026,1,1))
        self.assertIsNone(rows[0]["home_shots"])
        self.assertIsNone(rows[0]["home_corners"])
    def test_compare_reports_conflicts_read_only(self):
        src=[{"league_code":"E0","season":"2025/26","match_date":"2025-08-01",
              "home_team":"Man United","away_team":"Arsenal","home_goals":1,"away_goals":0}]
        db=[{"league_code":"E0","season":"2025/26","match_date":"2025-08-01",
             "home_team":"Man United","away_team":"Arsenal","home_goals":2,"away_goals":0}]
        result=import_datahub.compare(src,db,{})
        self.assertEqual(result["matched_matches"],1)
        self.assertEqual(result["score_conflict_count"],1)
        self.assertEqual(result["datahub_only_candidates"],0)
        self.assertIn("no insert",result["policy"])

if __name__=="__main__": unittest.main()
