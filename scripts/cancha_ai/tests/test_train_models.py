import sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import train_models as tm

class TrainingTests(unittest.TestCase):
 def test_numeric_features_exclude_labels_and_identifiers(self):
  rows=[{"match_date":"2020-01-01","match_id_source":"1","home_team":"A","form":"1.2","label_over_1_5":"1"},{"match_date":"2020-01-02","match_id_source":"2","home_team":"B","form":"1.5","label_over_1_5":"0"}]
  names,x=tm.make_features(rows)
  self.assertEqual(names,["form"]);self.assertEqual(x.shape,(2,1))
 def test_walk_forward_has_strictly_prior_training_dates(self):
  rows=[{"match_date":f"2020-01-{i:02d}"} for i in range(1,21)]
  folds=tm.make_folds(rows);self.assertEqual(len(folds),3)
  for _,train,test,start,end in folds:
   self.assertTrue(all(rows[i]["match_date"]<start for i in train))
   self.assertTrue(all(start<=rows[i]["match_date"]<=end for i in test))
 def test_same_day_is_not_split_between_train_and_test(self):
  rows=[{"match_date":d} for d in ["2020-01-01","2020-01-02","2020-01-02","2020-01-03","2020-01-04","2020-01-05"]]
  for _,train,test,start,end in tm.make_folds(rows):
   self.assertTrue(all(rows[i]["match_date"]<start for i in train))
   self.assertTrue(all(rows[i]["match_date"]>=start for i in test))
 def test_count_market_reports_aggregate_baseline_and_never_auto_adopts(self):
  old_train,old_eval=tm.MIN_TRAIN,tm.MIN_EVAL
  tm.MIN_TRAIN,tm.MIN_EVAL=2,1
  self.addCleanup(setattr,tm,"MIN_TRAIN",old_train)
  self.addCleanup(setattr,tm,"MIN_EVAL",old_eval)
  rows=[{"match_date":f"2020-01-{i:02d}","form":str(i%4),"label_home_goals":str(i%3)} for i in range(1,21)]
  _,x=tm.make_features(rows)
  report,model=tm.count_eval(rows,x,tm.make_folds(rows),"label_home_goals")
  self.assertIsNotNone(model)
  self.assertEqual(report["status"],"evaluated")
  self.assertIn("baseline_mae",report)
  self.assertIn("baseline_poisson_deviance",report)
  self.assertIn("beats_base_rate",report)
  self.assertFalse(report["adopt_candidate"])

if __name__=="__main__":unittest.main()
