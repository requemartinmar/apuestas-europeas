import sys, unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from audit_fbref_pilot import norm,season_code,key,compare

class FBrefPilotTests(unittest.TestCase):
 def test_normalizes_team(self): self.assertEqual(norm("Atlético de Madrid"),"atleticodemadrid")
 def test_normalizes_season(self): self.assertEqual(season_code("2026-2027"),"2026/27")
 def test_aliases_are_competition_scoped(self):
  aliases={("SP1","atleticodemadrid"):"club-1"}
  row={"league_code":"SP1","season":"2026/27","match_date":"2026-08-01","home_team":"Atlético de Madrid","away_team":"Sevilla"}
  self.assertEqual(key(row,aliases)[3],"id:club-1")
  row["league_code"]="E0"; self.assertEqual(key(row,aliases)[3],"name:atleticodemadrid")
 def test_compares_fixture_and_existing_fields(self):
  src=[{"league_code":"SP1","season":"2026/27","match_date":"2026-08-01","home_team":"Espanyol","away_team":"Real Madrid","fbref_venue":"home","fbref_shots":8,"fbref_sot":3,"fbref_yellow":5,"fbref_red":0}]
  db=[{"league_code":"SP1","season":"2026/27","match_date":"2026-08-01","home_team":"Espanyol","away_team":"Real Madrid","home_shots":8,"home_shots_on_target":3,"home_yellow":5,"home_red":0}]
  out=compare(src,db,{})
  self.assertEqual(out["exact_overlap"],1)
  self.assertEqual(out["field_comparison"]["shots"]["equality_rate"],1.0)
  self.assertEqual(out["field_comparison"]["yellow"]["equality_rate"],1.0)
if __name__=="__main__": unittest.main()
