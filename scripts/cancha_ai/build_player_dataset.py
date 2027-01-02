#!/usr/bin/env python3
"""Build leakage-safe player-match rows from open_matchday_player_match_stats."""
from __future__ import annotations
import csv,json,os,sys
from collections import defaultdict
from datetime import date
from pathlib import Path

OUT=Path(os.environ.get("CANCHA_AI_OUTPUT_DIR","artifacts/cancha-ai"))
FIELDS=["id","competition_id","season","fixture_key","match_date","home_team","away_team","team_name","side","player_id","player_name","position","is_starter","minutes_played","goals","assists","shots_total","shots_on_target","fouls_committed","yellow_cards","red_cards","source","captured_at"]
TARGETS=("goals","assists","shots_total","shots_on_target","fouls_committed","yellow_cards","red_cards")
WINDOWS=(3,5,10)

def day(v):return date.fromisoformat(str(v)[:10])
def number(v):
 if v is None or v=="":return None
 try:
  x=int(v);return x if x>=0 else None
 except (TypeError,ValueError):return None
def record(r):
 return {"date":day(r["match_date"]),"minutes":number(r.get("minutes_played")),"starter":r.get("is_starter") is True,**{k:number(r.get(k)) for k in TARGETS}}

def build(rows):
 valid=[];invalid=0;duplicates=0;conflicts=set();seen={}
 for r in rows:
  if not r.get("competition_id") or not r.get("player_id") or not r.get("fixture_key") or not r.get("match_date") or number(r.get("minutes_played")) is None or number(r.get("minutes_played"))<=0 or not any(number(r.get(k)) is not None for k in TARGETS):
   invalid+=1;continue
  key=(str(r["competition_id"]),str(r["season"]),str(r["fixture_key"]),str(r["player_id"]))
  sig=tuple((k,str(r.get(k))) for k in FIELDS if k not in {"id","source","captured_at","player_name"})
  if key in seen:
   if seen[key]!=sig:conflicts.add(key)
   else:duplicates+=1
   continue
  seen[key]=sig;valid.append(r)
 valid=[r for r in valid if (str(r["competition_id"]),str(r["season"]),str(r["fixture_key"]),str(r["player_id"])) not in conflicts]
 valid.sort(key=lambda r:(int(r["competition_id"]),day(r["match_date"]),str(r["fixture_key"]),int(r["player_id"])))
 history=defaultdict(list);out=[];i=0
 while i<len(valid):
  comp=str(valid[i]["competition_id"]);dt=day(valid[i]["match_date"]);batch=[]
  while i<len(valid) and str(valid[i]["competition_id"])==comp and day(valid[i]["match_date"])==dt:batch.append(valid[i]);i+=1
  for r in batch:
   hist=history[(comp,str(r["player_id"]))]
   f={"competition_id":int(comp),"season":r.get("season"),"fixture_key":r["fixture_key"],"match_date":dt.isoformat(),"player_id":int(r["player_id"]),"player_name":r.get("player_name"),"team_name":r.get("team_name"),"position":r.get("position"),"is_starter":r.get("is_starter"),"minutes_played":number(r.get("minutes_played")),"prev_appearances":len(hist),"days_since_last":(dt-hist[-1]["date"]).days if hist else None}
   for w in WINDOWS:
    recent=hist[-w:];mins=[x["minutes"] for x in recent if x["minutes"] is not None]
    f[f"prev_last{w}_minutes_avg"]=round(sum(mins)/len(mins),4) if mins else None
    f[f"prev_last{w}_starter_rate"]=round(sum(x["starter"] for x in recent)/len(recent),4) if recent else None
    for target in TARGETS:
     vals=[x[target] for x in recent if x[target] is not None]
     f[f"prev_last{w}_{target}_n"]=len(vals);f[f"prev_last{w}_{target}_avg"]=round(sum(vals)/len(vals),4) if vals else None
   for target in TARGETS:f["label_"+target]=number(r.get(target))
   out.append(f)
  for r in batch:history[(comp,str(r["player_id"]))].append(record(r))
 manifest={"rows_source":len(rows),"rows_exported":len(out),"invalid_or_empty_rows":invalid,"duplicates_ignored":duplicates,"conflicting_rows_excluded":len(conflicts),"competitions":{},"date_range":{"first":min((x["match_date"] for x in out),default=None),"last":max((x["match_date"] for x in out),default=None)},"eligibility":"only appearances with minutes_played > 0 and at least one non-null target; actual zero stats retained"}
 for comp in sorted({str(x["competition_id"]) for x in out}):
  sub=[x for x in out if str(x["competition_id"])==comp]
  manifest["competitions"][comp]={"rows":len(sub),"players":len({x["player_id"] for x in sub}),"eligible_after_3_prior_apps":sum(x["prev_appearances"]>=3 for x in sub),"label_coverage":{t:sum(x.get("label_"+t) is not None for x in sub) for t in TARGETS}}
 return out,manifest

def main():
 from build_dataset import fetch_rest_table
 rows=fetch_rest_table("open_matchday_player_match_stats",",".join(FIELDS),"match_date.asc,id.asc")
 data,manifest=build(rows);OUT.mkdir(parents=True,exist_ok=True);p=OUT/"player_matches_dataset_v1.csv";cols=sorted({k for r in data for k in r})
 with p.open("w",newline="",encoding="utf-8") as f:w=csv.DictWriter(f,fieldnames=cols);w.writeheader();w.writerows(data)
 (OUT/"player_dataset_manifest.json").write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding="utf-8")
 print(json.dumps(manifest,ensure_ascii=False,indent=2));return 0
if __name__=="__main__":
 try:raise SystemExit(main())
 except Exception as e:print(f"Player dataset build failed: {e}",file=sys.stderr);raise SystemExit(1)
