#!/usr/bin/env python3
"""Competition-isolated CANCHA AI training with expanding chronological validation."""
from __future__ import annotations
import csv,json,math,os,sys
from collections import Counter
from datetime import datetime,timezone
from pathlib import Path
import numpy as np
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression,PoissonRegressor
from sklearn.metrics import accuracy_score,brier_score_loss,log_loss,mean_absolute_error,mean_poisson_deviance
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

INPUT=Path(os.getenv("CANCHA_AI_DATASET","artifacts/cancha-ai/matches_dataset_v1.csv"))
OUT=Path(os.getenv("CANCHA_AI_TRAIN_OUTPUT","artifacts/cancha-ai/training"))
MIN_TRAIN=int(os.getenv("CANCHA_AI_MIN_TRAIN_ROWS","500"))
MIN_EVAL=int(os.getenv("CANCHA_AI_MIN_EVAL_ROWS","100"))
FOLDS=int(os.getenv("CANCHA_AI_WALK_FORWARD_FOLDS","3"))
EXCLUDE={"match_id_source","league_code","league_name","season","match_date","kickoff_time","home_team","away_team","cutoff_rule"}
BINARY={"over_1_5":"label_over_1_5","over_2_5":"label_over_2_5","btts":"label_btts"}
COUNT=["label_home_goals","label_away_goals"]+[f"label_{s}_{m}" for s in ("home","away") for m in ("shots","shots_on_target","corners","yellow","red","fouls")]

def num(v):
 try:
  x=float(v); return x if math.isfinite(x) else None
 except (TypeError,ValueError): return None

def make_features(rows):
 cols=[]; data=[]
 for key in rows[0]:
  if key in EXCLUDE or key.startswith("label_"): continue
  vals=[num(r.get(key)) for r in rows]
  if any(v is not None for v in vals):
   cols.append(key); data.append([np.nan if v is None else v for v in vals])
 return cols,np.asarray(data,dtype=float).T if data else np.empty((len(rows),0))

def pipe(kind):
 return Pipeline([("impute",SimpleImputer(strategy="median",add_indicator=True)),("scale",StandardScaler()),("model",PoissonRegressor(alpha=1,max_iter=500) if kind=="poisson" else LogisticRegression(C=.25,max_iter=1000,solver="lbfgs",random_state=42))])

def make_folds(rows):
 dates=sorted({r["match_date"] for r in rows if r.get("match_date")})
 if len(dates)<4:return []
 remaining=dates[max(1,int(len(dates)*.60)):]
 blocks=[b.tolist() for b in np.array_split(np.asarray(remaining,dtype=object),min(FOLDS,len(remaining))) if len(b)]
 out=[]
 for n,b in enumerate(blocks,1):
  a,z=b[0],b[-1]; tr=[i for i,r in enumerate(rows) if r["match_date"]<a]; te=[i for i,r in enumerate(rows) if a<=r["match_date"]<=z]
  if tr and te:out.append((n,tr,te,a,z))
 return out

def ece_binary(y,p,bins=10):
 edges=np.linspace(0,1,bins+1);total=len(y);score=0.0
 for lo,hi in zip(edges[:-1],edges[1:]):
  mask=(p>=lo)&(p<(hi if hi<1 else hi+1e-12))
  if mask.any():score+=mask.sum()/total*abs(float(y[mask].mean())-float(p[mask].mean()))
 return float(score)
def ece_top_label(y,p,bins=10):
 confidence=p.max(axis=1);correct=(p.argmax(axis=1)==y).astype(float);return ece_binary(correct,confidence,bins)
def binary_eval(rows,X,folds,label):
 reports=[]; yy=[];pp=[];bb=[]
 for n,tr,te,a,z in folds:
  tr=[i for i in tr if num(rows[i].get(label)) is not None];te=[i for i in te if num(rows[i].get(label)) is not None]
  if len(tr)<MIN_TRAIN or len(te)<MIN_EVAL:continue
  yt=np.array([int(num(rows[i][label])) for i in tr]); y=np.array([int(num(rows[i][label])) for i in te])
  if len(np.unique(yt))<2:continue
  model=pipe("logistic").fit(X[tr],yt); classes=list(model.named_steps["model"].classes_);p=model.predict_proba(X[te])[:,classes.index(1)];base=np.full(len(y),yt.mean())
  reports.append({"fold":n,"train_rows":len(tr),"test_rows":len(te),"test_start":a,"test_end":z,"model_brier":float(brier_score_loss(y,p)),"baseline_brier":float(brier_score_loss(y,base)),"model_log_loss":float(log_loss(y,p,labels=[0,1])),"baseline_log_loss":float(log_loss(y,base,labels=[0,1])),"model_ece_10":ece_binary(y,p),"baseline_ece_10":ece_binary(y,base)})
  yy.extend(y);pp.extend(p);bb.extend(base)
 if not reports:return {"status":"insufficient_evaluation_sample","folds":[]},None
 ids=[i for i,r in enumerate(rows) if num(r.get(label)) is not None]; yf=np.array([int(num(rows[i][label])) for i in ids])
 fitted=pipe("logistic").fit(X[ids],yf) if len(ids)>=MIN_TRAIN and len(np.unique(yf))==2 else None
 mb=brier_score_loss(yy,pp);bl=brier_score_loss(yy,bb);ml=log_loss(yy,pp,labels=[0,1]);ll=log_loss(yy,bb,labels=[0,1])
 return {"status":"evaluated","folds":reports,"oos_rows":len(yy),"model_brier":float(mb),"baseline_brier":float(bl),"model_log_loss":float(ml),"baseline_log_loss":float(ll),"model_ece_10":ece_binary(np.asarray(yy),np.asarray(pp)),"baseline_ece_10":ece_binary(np.asarray(yy),np.asarray(bb)),"beats_base_rate":bool(mb<bl and ml<=ll),"adopt_candidate":False,"adoption_blocker":"CANCHA Poisson v1 snapshot comparison and multi-window stability review still required"},fitted

def result_eval(rows,X,folds):
 order=["A","D","H"]; reports=[]; yy=[];pp=[];bb=[]
 for n,tr,te,a,z in folds:
  tr=[i for i in tr if rows[i].get("label_result") in order];te=[i for i in te if rows[i].get("label_result") in order]
  if len(tr)<MIN_TRAIN or len(te)<MIN_EVAL:continue
  yt=np.array([rows[i]["label_result"] for i in tr]);y=np.array([rows[i]["label_result"] for i in te])
  if len(set(yt))<3:continue
  model=pipe("logistic").fit(X[tr],yt); classes=list(model.named_steps["model"].classes_); raw=model.predict_proba(X[te]);p=np.zeros((len(te),3))
  for j,c in enumerate(classes):p[:,order.index(c)]=raw[:,j]
  counts=Counter(yt);base=np.tile([counts[c]/len(yt) for c in order],(len(te),1));yi=np.array([order.index(v) for v in y]);one=np.eye(3)[yi]
  mb=float(np.mean(np.sum((p-one)**2,axis=1)));bl=float(np.mean(np.sum((base-one)**2,axis=1)));ml=float(log_loss(y,p,labels=order));ll=float(log_loss(y,base,labels=order))
  reports.append({"fold":n,"train_rows":len(tr),"test_rows":len(te),"test_start":a,"test_end":z,"model_brier":mb,"baseline_brier":bl,"model_log_loss":ml,"baseline_log_loss":ll,"top_label_ece_10":ece_top_label(yi,p),"accuracy":float(accuracy_score(y,model.predict(X[te])))})
  yy.extend(yi);pp.extend(p);bb.extend(base)
 if not reports:return {"status":"insufficient_evaluation_sample","folds":[]},None
 ids=[i for i,r in enumerate(rows) if r.get("label_result") in order]; yf=[rows[i]["label_result"] for i in ids]
 fitted=pipe("logistic").fit(X[ids],yf) if len(ids)>=MIN_TRAIN and len(set(yf))==3 else None
 y=np.asarray(yy);p=np.asarray(pp);base=np.asarray(bb);one=np.eye(3)[y];mb=float(np.mean(np.sum((p-one)**2,axis=1)));bl=float(np.mean(np.sum((base-one)**2,axis=1)));ml=float(log_loss(y,p,labels=[0,1,2]));ll=float(log_loss(y,base,labels=[0,1,2]))
 return {"status":"evaluated","folds":reports,"oos_rows":len(y),"model_brier":mb,"baseline_brier":bl,"model_log_loss":ml,"baseline_log_loss":ll,"top_label_ece_10":ece_top_label(y,p),"beats_base_rate":bool(mb<bl and ml<=ll),"adopt_candidate":False,"adoption_blocker":"CANCHA Poisson v1 snapshot comparison and multi-window stability review still required"},fitted

def count_eval(rows,X,folds,label):
 reports=[];yy=[];pp=[];bb=[]
 for n,tr,te,a,z in folds:
  tr=[i for i in tr if num(rows[i].get(label)) is not None];te=[i for i in te if num(rows[i].get(label)) is not None]
  if len(tr)<MIN_TRAIN or len(te)<MIN_EVAL:continue
  yt=np.array([num(rows[i][label]) for i in tr]);y=np.array([num(rows[i][label]) for i in te]);model=pipe("poisson").fit(X[tr],yt);p=np.maximum(model.predict(X[te]),1e-8);base=np.full(len(y),yt.mean())
  reports.append({"fold":n,"train_rows":len(tr),"test_rows":len(te),"test_start":a,"test_end":z,"model_mae":float(mean_absolute_error(y,p)),"baseline_mae":float(mean_absolute_error(y,base)),"model_poisson_deviance":float(mean_poisson_deviance(y,p)),"baseline_poisson_deviance":float(mean_poisson_deviance(y,base))})
  yy.extend(y);pp.extend(p);bb.extend(base)
 if not reports:return {"status":"insufficient_evaluation_sample","folds":[]},None
 ids=[i for i,r in enumerate(rows) if num(r.get(label)) is not None];fitted=pipe("poisson").fit(X[ids],[num(rows[i][label]) for i in ids]) if len(ids)>=MIN_TRAIN else None
 model_mae=float(mean_absolute_error(yy,pp));baseline_mae=float(mean_absolute_error(yy,bb))
 model_dev=float(mean_poisson_deviance(yy,np.maximum(pp,1e-8)));baseline_dev=float(mean_poisson_deviance(yy,np.maximum(bb,1e-8)))
 beats=bool(model_mae<baseline_mae and model_dev<baseline_dev)
 return {"status":"evaluated","folds":reports,"oos_rows":len(yy),"model_mae":model_mae,"baseline_mae":baseline_mae,"model_poisson_deviance":model_dev,"baseline_poisson_deviance":baseline_dev,"beats_base_rate":beats,"adopt_candidate":False,"adoption_blocker":"CANCHA Poisson v1 comparison, calibration and multi-window stability review still required"},fitted

def main():
 if not INPUT.exists():raise RuntimeError(f"Dataset not found: {INPUT}")
 with INPUT.open(newline="",encoding="utf-8") as f:rows=list(csv.DictReader(f))
 if not rows:raise RuntimeError("Dataset is empty")
 OUT.mkdir(parents=True,exist_ok=True);summary={"version":"cancha-ai-walkforward-v1","generated_at_utc":datetime.now(timezone.utc).isoformat(),"input_rows":len(rows),"minimum_train_rows":MIN_TRAIN,"minimum_eval_rows":MIN_EVAL,"competitions":{},"current_model_comparison":"CANCHA Poisson v1 snapshots not yet joined; no candidate is auto-adopted"};bundles={}
 for league in sorted({r["league_code"] for r in rows}):
  part=[r for r in rows if r["league_code"]==league];part.sort(key=lambda r:(r["match_date"],r.get("kickoff_time") or ""));names,X=make_features(part);folds=make_folds(part)
  entry={"rows":len(part),"dates":len({r["match_date"] for r in part}),"feature_count":len(names),"fold_count":len(folds),"markets":{}}
  if len(part)<MIN_TRAIN+MIN_EVAL or X.shape[1]==0 or not folds:entry["status"]="insufficient_competition_history";summary["competitions"][league]=entry;continue
  tasks={"1x2":lambda:result_eval(part,X,folds),**{k:(lambda lab=v:binary_eval(part,X,folds,lab)) for k,v in BINARY.items()},**{k:(lambda lab=v:count_eval(part,X,folds,lab)) for k,v in {m:m for m in COUNT}.items()}}
  for market,fn in tasks.items():
   report,model=fn();entry["markets"][market]=report
   if model is not None:bundles[f"{league}_{market}"]={"model":model,"feature_names":names,"competition":league,"market":market,"version":summary["version"]}
  entry["status"]="evaluated" if any(v["status"]=="evaluated" for v in entry["markets"].values()) else "insufficient_evaluation_sample";summary["competitions"][league]=entry
 if bundles:
  import joblib
  joblib.dump(bundles,OUT/"cancha_ai_models.joblib",compress=3)
 path=OUT/"walk_forward_metrics.json";path.write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding="utf-8")
 print(json.dumps({"input_rows":len(rows),"model_artifacts":len(bundles),"competitions":{k:{"rows":v["rows"],"status":v["status"],"markets":{m:{k:x.get(k) for k in ("status","oos_rows","model_brier","baseline_brier","model_log_loss","baseline_log_loss","model_mae","baseline_mae","model_poisson_deviance","baseline_poisson_deviance","beats_base_rate","adopt_candidate")} for m,x in v.get("markets",{}).items()}} for k,v in summary["competitions"].items()}},ensure_ascii=False,indent=2))
 return 0
if __name__=="__main__":
 try:raise SystemExit(main())
 except Exception as e:print(f"CANCHA AI training failed: {e}",file=sys.stderr);raise SystemExit(1)
