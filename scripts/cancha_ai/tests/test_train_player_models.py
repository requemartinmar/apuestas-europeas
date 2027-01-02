import sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import train_player_models as pm

class PlayerTrainingTests(unittest.TestCase):
 def test_player_market_reports_aggregate_baseline_and_never_auto_adopts(self):
  old_train,old_eval,old_history=pm.MIN_TRAIN,pm.MIN_EVAL,pm.MIN_HISTORY
  pm.MIN_TRAIN,pm.MIN_EVAL,pm.MIN_HISTORY=2,1,1
  self.addCleanup(setattr,pm,"MIN_TRAIN",old_train)
  self.addCleanup(setattr,pm,"MIN_EVAL",old_eval)
  self.addCleanup(setattr,pm,"MIN_HISTORY",old_history)
  rows=[{"match_date":f"2020-01-{i:02d}","prev_appearances":"4","player_form":str(i%3),"label_goals":str(i%2)} for i in range(1,21)]
  _,x=pm.features(rows)
  report,model=pm.evaluate(rows,x,pm.folds_for(rows),"goals")
  self.assertIsNotNone(model)
  self.assertEqual(report["status"],"evaluated")
  self.assertIn("baseline_mae",report)
  self.assertIn("baseline_poisson_deviance",report)
  self.assertIn("beats_base_rate",report)
  self.assertFalse(report["adopt_candidate"])

if __name__=="__main__":unittest.main()
