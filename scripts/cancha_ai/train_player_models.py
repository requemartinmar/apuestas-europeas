#!/usr/bin/env python3
"""Train per-competition player-stat Poisson models; projections are conditional on appearance."""
from __future__ import annotations
import csv,json,math,os,sys
from datetime import datetime,timezone
from pathlib import Path
import numpy as np
from sklearn.impute import SimpleImputer
from sklearn.linear_model import PoissonRegressor
from sklearn.metrics import mean_absolute_error,mean_poisson_deviance
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
INPUT=Path(os.getenv("CANCHA_AI_PLAYER_DATASET","artifacts/cancha-ai/player_matches_dataset_v1.csv"))
OUT=Path(os.getenv("CANCHA_AI_TRAIN_OUTPUT","artifacts/cancha-ai/training"))
MIN_TRAIN=int(os.getenv("CANCHA_AI_PLAYER_MIN_TRAIN_ROWS","300"))
MIN_EVAL=int(os.getenv("CANCHA_AI_PLAYER_MIN_EVAL_ROWS","50"))
MIN_HISTORY=int(os.getenv("CANCHA_AI_PLAYER_MIN_PRIOR_APPS","3"))
FOLDS=int(os.getenv("CANCHA_AI_PLAYER_FOLDS","2"))
TARGETS=("goals","assists","shots_total","shots_on_target","fouls_committed","yellow_cards","red_cards")
EXCLUDE={"competition_id","season","fixture_key","match_date","player_id","player_name","team_name","position","is_starter","minutes_played"}
def num(v):
 try:
  x=float(v);return x if math.isfinite(x) else None
 except (TypeError,ValueError):return None
def pipe():return Pipeline([("impute",SimpleImputer(strategy="median",add_indicator=True)),("scale",StandardScaler()),("model",PoissonRegressor(alpha=1,max_iter=500))])
def features(rows):
 cols=[];arr=[]
 for k in rows[0]:
  if k in EXCLUDE or k.startswith("label_"):continue
  vals=[num(r.get(k)) for r in rows]
  if any(v is not None for v in vals):cols.append(k);arr.append([np.nan if v is None else v for v in vals])
 return cols,np.asarray(arr,dtype=float).T if arr else np.empty((len(rows),0))
def folds_for(rows):
 dates=sorted({r["match_date"] for r in rows});remaining=dates[max(1,int(len(dates)*.60)):]
 if not remaining:return []
 blocks=[b.tolist() for b in np.array_split(np.asarray(remaining,dtype=object),min(FOLDS,len(remaining))) if len(b)];out=[]
 for k,b in enumerate(blocks,1):
  a,z=b[0],b[-1];tr=[i for i,r in enumerate(rows) if r["match_date"]<a];te=[i for i,r in enumerate(rows) if a<=r["match_date"]<=z]
  if tr and te:out.append((k,tr,te,a,z))
 return out
def evaluate(rows,X,folds,target):
 reports=[];ys=[];ps=[];bs=[]
 for k,tr,te,a,z in folds:
  tr=[i for i in tr if int(rows[i]["prev_appearances"])>=MIN_HISTORY and num(rows[i].get("label_"+target)) is not None]
  te=[i for i in te if int(rows[i]["prev_appearances"])>=MIN_HISTORY and num(rows[i].get("label_"+target)) is not None]
  if len(tr)<MIN_TRAIN or len(te)<MIN_EVAL:continue
  yt=np.array([num(rows[i]["label_"+target]) for i in tr]);y=np.array([num(rows[i]["label_"+target]) for i in te])
  model=pipe().fit(X[tr],yt);p=np.maximum(model.predict(X[te]),1e-8);base=np.full(len(y),yt.mean())
  reports.append({"fold":k,"train_rows":len(tr),"test_rows":len(te),"test_start":a,"test_end":z,"model_mae":float(mean_absolute_error(y,p)),"baseline_mae":float(mean_absolute_error(y,base)),"model_poisson_deviance":float(mean_poisson_deviance(y,p)),"baseline_poisson_deviance":float(mean_poisson_deviance(y,base))})
  ys.extend(y.tolist());ps.extend(p.tolist());bs.extend(base.tolist())
 if not reports:return {"status":"insufficient_evaluation_sample","folds":[]},None
 ids=[i for i,r in enumerate(rows) if int(r["prev_appearances"])>=MIN_HISTORY and num(r.get("label_"+target)) is not None]
 fitted=pipe().fit(X[ids],[num(rows[i]["label_"+target]) for i in ids]) if len(ids)>=MIN_TRAIN else None
 model_mae=float(mean_absolute_error(ys,ps));baseline_mae=float(mean_absolute_error(ys,bs))
 model_dev=float(mean_poisson_deviance(ys,np.maximum(ps,1e-8)));baseline_dev=float(mean_poisson_deviance(ys,np.maximum(bs,1e-8)))
 beats=bool(model_mae<baseline_mae and model_dev<baseline_dev)
 return {"status":"evaluated","folds":reports,"oos_rows":len(ys),"model_mae":model_mae,"baseline_mae":baseline_mae,"model_poisson_deviance":model_dev,"baseline_poisson_deviance":baseline_dev,"beats_base_rate":beats,"adopt_candidate":False,"adoption_blocker":"Player model requires stronger season coverage, calibration and repeated walk-forward validation"},fitted
def main():
 if not INPUT.exists():raise RuntimeError(f"Player dataset not found: {INPUT}")
 with INPUT.open(newline="",encoding="utf-8") as f:all_rows=list(csv.DictReader(f))
 OUT.mkdir(parents=True,exist_ok=True);summary={"version":"cancha-player-walkforward-v1","generated_at_utc":datetime.now(timezone.utc).isoformat(),"input_rows":len(all_rows),"minimum_prior_appearances":MIN_HISTORY,"minimum_train_rows":MIN_TRAIN,"minimum_eval_rows":MIN_EVAL,"competitions":{}};bundles={}
 for comp in sorted({r["competition_id"] for r in all_rows}):
  rows=[r for r in all_rows if r["competition_id"]==comp];rows.sort(key=lambda r:r["match_date"]);names,X=features(rows);folds=folds_for(rows)
  entry={"rows":len(rows),"players":len({r["player_id"] for r in rows}),"eligible_rows":sum(int(r["prev_appearances"])>=MIN_HISTORY for r in rows),"fold_count":len(folds),"markets":{}}
  for target in TARGETS:
   report,model=evaluate(rows,X,folds,target);entry["markets"][target]=report
   if model is not None:bundles[f"{comp}_{target}"]={"model":model,"feature_names":names,"competition_id":int(comp),"market":target,"version":summary["version"],"condition":"at least 3 prior appearances; prediction conditional on appearing"}
  entry["status"]="evaluated" if any(v["status"]=="evaluated" for v in entry["markets"].values()) else "insufficient_evaluation_sample";summary["competitions"][comp]=entry
 if bundles:
  import joblib
  joblib.dump(bundles,OUT/"cancha_ai_player_models.joblib",compress=3)
 (OUT/"player_walk_forward_metrics.json").write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding="utf-8")
 print(json.dumps({"input_rows":len(all_rows),"model_artifacts":len(bundles),"competitions":{k:{"rows":v["rows"],"eligible_rows":v["eligible_rows"],"status":v["status"],"markets":{m:{k:x.get(k) for k in ("status","oos_rows","model_mae","baseline_mae","model_poisson_deviance","baseline_poisson_deviance","beats_base_rate","adopt_candidate")} for m,x in v["markets"].items()}} for k,v in summary["competitions"].items()}},ensure_ascii=False,indent=2));return 0
if __name__=="__main__":
 try:raise SystemExit(main())
 except Exception as e:print(f"Player model training failed: {e}",file=sys.stderr);raise SystemExit(1)
