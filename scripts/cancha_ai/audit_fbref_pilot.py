#!/usr/bin/env python3
"""Read-only FBref pilot: scrape top-five match logs and compare with CANCHA."""
from __future__ import annotations
import json, os, re, sys, unicodedata, urllib.parse, urllib.request, urllib.error
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SUPABASE_URL=os.environ.get("SUPABASE_URL","https://ieqwkcznmbvewtavbpbn.supabase.co").rstrip("/")
SUPABASE_KEY=os.environ.get("SUPABASE_SERVICE_ROLE_KEY","")
OUT=Path(os.environ.get("CANCHA_FBREF_OUTPUT_DIR","artifacts/cancha-fbref"))
CACHE=Path(os.environ.get("SOCCERDATA_DIR","artifacts/soccerdata-cache"))
SEASON=os.environ.get("FBREF_SEASON","2027")
LEAGUES={"ENG-Premier League":"E0","ESP-La Liga":"SP1","FRA-Ligue 1":"F1","GER-Bundesliga":"D1","ITA-Serie A":"I1"}
DB_SELECT="league_code,season,match_date,home_team,away_team,home_goals,away_goals,home_shots,away_shots,home_shots_on_target,away_shots_on_target,home_yellow,away_yellow,home_red,away_red"

def norm(v: Any)->str:
    s=unicodedata.normalize("NFKD",str(v or ""))
    s="".join(c for c in s if not unicodedata.combining(c)).casefold()
    return re.sub(r"[^a-z0-9]+","",s)

def season_code(v: Any)->str:
    s=str(v or "").strip()
    m=re.fullmatch(r"(\d{4})[-/](\d{4})",s)
    return f"{m.group(1)}/{m.group(2)[-2:]}" if m else s

def flatten(df):
    import pandas as pd
    x=df.copy()
    if isinstance(x.columns,pd.MultiIndex):
        x.columns=[str(next((p for p in reversed(c) if str(p) not in ("","None")), c[-1])) for c in x.columns.to_flat_index()]
    else: x.columns=[str(c) for c in x.columns]
    return x

def val(row: pd.Series,*names):
    for name in names:
        if name in row.index:
            x=row[name]
            if pd.isna(x): return None
            return x.item() if hasattr(x,"item") else x
    return None

def fetch_db(table,select,order):
    if not SUPABASE_KEY: raise RuntimeError("SUPABASE_SERVICE_ROLE_KEY is missing; configure it in GitHub Actions secrets.")
    rows=[]; offset=0
    while True:
        q=urllib.parse.urlencode({"select":select,"order":order,"limit":"1000","offset":str(offset)})
        req=urllib.request.Request(f"{SUPABASE_URL}/rest/v1/{table}?{q}",headers={"apikey":SUPABASE_KEY,"Authorization":f"Bearer {SUPABASE_KEY}","Accept":"application/json"})
        try:
            with urllib.request.urlopen(req,timeout=60) as res: page=json.loads(res.read().decode())
        except urllib.error.HTTPError as e: raise RuntimeError(f"Supabase read {table} failed ({e.code}): {e.read().decode(errors='replace')[:250]}") from e
        if not isinstance(page,list): raise RuntimeError(f"Unexpected Supabase response for {table}")
        rows.extend(page)
        if len(page)<1000:return rows
        offset+=1000

def fetch_fbref():
    import soccerdata as sd
    CACHE.mkdir(parents=True,exist_ok=True); records=[]; coverage={}
    for league,code in LEAGUES.items():
        scraper=sd.FBref(leagues=league,seasons=SEASON,data_dir=CACHE/"FBref",no_store=False)
        frames=[]
        for kind in ("schedule","shooting","misc"):
            frame=scraper.read_team_match_stats(stat_type=kind)
            if frame is None or frame.empty: raise RuntimeError(f"FBref returned no {kind} logs for {league}")
            frames.append(flatten(frame))
        combined=pd.concat(frames,axis=1)
        combined=combined.loc[:,~combined.columns.duplicated()].reset_index()
        start=len(records); teams=set()
        for _,r in combined.iterrows():
            team=str(val(r,"team") or "").strip(); opp=str(val(r,"opponent","Opponent") or "").strip()
            day=val(r,"date","Date"); venue=str(val(r,"venue","Venue") or "").strip().casefold()
            if not team or not opp or day is None or venue not in ("home","away"): continue
            if venue=="home": home,away=team,opp; hg,ag=val(r,"GF"),val(r,"GA")
            else: home,away=opp,team; hg,ag=val(r,"GA"),val(r,"GF")
            records.append({
              "league_code":code,"season":f"{int(SEASON)-1}/{str(SEASON)[-2:]}","match_date":str(day)[:10],
              "home_team":home,"away_team":away,"home_goals":hg,"away_goals":ag,"fbref_venue":venue,
              "fbref_possession":val(r,"Poss"),"fbref_shots":val(r,"Sh"),"fbref_sot":val(r,"SoT"),
              "fbref_yellow":val(r,"CrdY"),"fbref_red":val(r,"CrdR"),"fbref_fouls":val(r,"Fls"),
              "fbref_fouls_drawn":val(r,"Fld"),"fbref_offsides":val(r,"Off"),"fbref_crosses":val(r,"Crs"),
              "fbref_interceptions":val(r,"Int"),"fbref_tackles_won":val(r,"TklW"),
              "fbref_attendance":val(r,"Attendance"),"fbref_captain":val(r,"Captain"),
              "fbref_formation":val(r,"Formation"),"fbref_opp_formation":val(r,"Opp Formation"),
              "fbref_referee":val(r,"Referee")})
            teams.add(team)
        rs=records[start:]
        fields=("fbref_possession","fbref_shots","fbref_sot","fbref_yellow","fbref_red","fbref_fouls","fbref_offsides","fbref_crosses","fbref_interceptions","fbref_tackles_won","fbref_attendance","fbref_captain","fbref_formation","fbref_referee")
        coverage[code]={"league":league,"team_log_rows":len(rs),"distinct_teams":len(teams),
          "distinct_fixtures":len({(x["match_date"],norm(x["home_team"]),norm(x["away_team"])) for x in rs}),
          "non_null_counts":{f:sum(x.get(f) is not None for x in rs) for f in fields}}
    return records,coverage

def key(row,aliases):
    league=str(row.get("league_code") or "")
    def ident(team):
        a=aliases.get((league,norm(team)))
        return "id:"+a if a else "name:"+norm(team)
    return (league,season_code(row.get("season")),str(row.get("match_date") or "")[:10],ident(row.get("home_team")),ident(row.get("away_team")))

def compare(source,db,aliases):
    # Keep both team perspectives: one home row and one away row per fixture.
    # This compares FBref's home values with home_* DB columns and away values
    # with away_* columns instead of silently dropping half the observations.
    idx={}
    duplicate_team_rows=0
    for r in source:
        k=key(r,aliases)
        venue=str(r.get("fbref_venue") or "").casefold()
        if venue not in ("home","away"):
            continue
        sides=idx.setdefault(k,{})
        if venue in sides:
            duplicate_team_rows+=1
            continue
        sides[venue]=r
    di={key(r,aliases):r for r in db}
    common=set(idx)&set(di)
    fields={"shots":("fbref_shots","shots"),"sot":("fbref_sot","shots_on_target"),"yellow":("fbref_yellow","yellow"),"red":("fbref_red","red")}
    checks={}
    for f,(sf,df) in fields.items():
        n=eq=0
        for k in common:
            d=di[k]
            for side,s in idx[k].items():
                a,b=s.get(sf),d.get(f"{side}_{df}")
                if a is not None and b is not None:
                    n+=1
                    try: eq+=int(float(a)==float(b))
                    except (ValueError,TypeError): pass
        checks[f]={"comparable":n,"equal":eq,"different":n-eq,"equality_rate":round(eq/n,4) if n else None}
    return {"fbref_fixture_keys":len(idx),"supabase_fixture_keys":len(di),"exact_overlap":len(common),
      "fbref_only":len(set(idx)-set(di)),"supabase_only":len(set(di)-set(idx)),
      "fbref_team_rows_in_overlap":sum(len(idx[k]) for k in common),
      "duplicate_team_rows_ignored":duplicate_team_rows,
      "overlap_by_competition":dict(sorted(Counter(k[0] for k in common).items())),
      "field_comparison":checks,"overlap_sample":[{"competition":k[0],"season":k[1],"date":k[2]} for k in sorted(common)[:25]]}

def run():
    source,coverage=fetch_fbref()
    aliases_rows=fetch_db("equipo_alias","hist_league,hist_team,equipo_id","hist_league.asc,hist_team.asc")
    aliases={(str(x["hist_league"]),norm(x["hist_team"])):str(x["equipo_id"]) for x in aliases_rows if x.get("hist_league") and x.get("hist_team") and x.get("equipo_id") is not None}
    db=fetch_db("historical_matches",DB_SELECT,"match_date.asc")
    report={"source":"FBref via SoccerData","generated_at_utc":datetime.now(timezone.utc).isoformat(),
      "season":f"{int(SEASON)-1}/{str(SEASON)[-2:]}","coverage_by_competition":coverage,"team_log_rows":len(source),
      "comparison":compare(source,db,aliases),
      "limitations":["HTML scraper, not a contractual API","Team match logs only; player match logs excluded","Exact competition/date/home/away matching; no fuzzy joins","Read-only; no Supabase writes or model training"]}
    OUT.mkdir(parents=True,exist_ok=True)
    (OUT/"fbref_pilot_report.json").write_text(json.dumps(report,indent=2,ensure_ascii=False),encoding="utf-8")
    print(json.dumps(report,indent=2,ensure_ascii=False)); return report

if __name__=="__main__":
    try: run()
    except Exception as exc:
        print(f"FBref pilot failed: {exc}",file=sys.stderr); raise SystemExit(1)
