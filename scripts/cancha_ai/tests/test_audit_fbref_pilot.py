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
 def test_compares_both_home_and_away_team_rows(self):
  base={"league_code":"SP1","season":"2026/27","match_date":"2026-08-01","home_team":"Espanyol","away_team":"Real Madrid"}
  src=[
   {**base,"fbref_venue":"home","fbref_shots":8,"fbref_sot":3,"fbref_yellow":5,"fbref_red":0},
   {**base,"fbref_venue":"away","fbref_shots":21,"fbref_sot":8,"fbref_yellow":1,"fbref_red":0},
  ]
  db=[{**base,"home_shots":8,"away_shots":21,"home_shots_on_target":3,"away_shots_on_target":8,
       "home_yellow":5,"away_yellow":1,"home_red":0,"away_red":0}]
  out=compare(src,db,{})
  self.assertEqual(out["exact_overlap"],1)
  self.assertEqual(out["fbref_team_rows_in_overlap"],2)
  for field in ("shots","sot","yellow","red"):
   self.assertEqual(out["field_comparison"][field]["comparable"],2)
   self.assertEqual(out["field_comparison"][field]["equal"],2)
   self.assertEqual(out["field_comparison"][field]["equality_rate"],1.0)
 def test_ignores_duplicate_perspective_without_double_counting(self):
  base={"league_code":"SP1","season":"2026/27","match_date":"2026-08-01","home_team":"Espanyol","away_team":"Real Madrid"}
  home={**base,"fbref_venue":"home","fbref_shots":8}
  away={**base,"fbref_venue":"away","fbref_shots":21}
  db=[{**base,"home_shots":8,"away_shots":21}]
  out=compare([home,home.copy(),away],db,{})
  self.assertEqual(out["duplicate_team_rows_ignored"],1)
  self.assertEqual(out["field_comparison"]["shots"]["comparable"],2)
  self.assertEqual(out["field_comparison"]["shots"]["equal"],2)
if __name__=="__main__": unittest.main()
