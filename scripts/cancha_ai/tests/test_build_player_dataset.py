import sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from build_player_dataset import build

def row(i,d,p,minutes=90,shots=2):
 return {"id":i,"competition_id":39,"season":2026,"fixture_key":f"f{i}","match_date":d+"T15:00:00Z","home_team":"A","away_team":"B","team_name":"A","side":"home","player_id":p,"player_name":f"P{p}","position":"FW","is_starter":True,"minutes_played":minutes,"goals":0,"assists":0,"shots_total":shots,"shots_on_target":1,"fouls_committed":1,"yellow_cards":0,"red_cards":0,"source":"open-matchday","captured_at":"2026-01-01T00:00:00Z"}

class PlayerDatasetTests(unittest.TestCase):
 def test_no_same_day_leakage(self):
  data,_=build([row(1,"2026-01-01",10),row(2,"2026-01-02",10),row(3,"2026-01-02",10),row(4,"2026-01-03",10)])
  self.assertEqual([x["prev_appearances"] for x in data if x["match_date"]=="2026-01-02"],[1,1])
  self.assertEqual(next(x for x in data if x["match_date"]=="2026-01-03")["prev_appearances"],3)
 def test_empty_and_zero_minutes_are_excluded(self):
  data,manifest=build([row(1,"2026-01-01",10,0),row(2,"2026-01-02",11,None)])
  self.assertEqual(data,[]);self.assertEqual(manifest["invalid_or_empty_rows"],2)
 def test_conflicting_duplicates_are_excluded(self):
  a=row(1,"2026-01-01",10);b=dict(a);b["id"]=2;b["shots_total"]=5
  data,manifest=build([a,b]);self.assertEqual(data,[]);self.assertEqual(manifest["conflicting_rows_excluded"],1)

if __name__=="__main__":unittest.main()
