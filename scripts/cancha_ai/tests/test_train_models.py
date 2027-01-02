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

if __name__=="__main__":unittest.main()
