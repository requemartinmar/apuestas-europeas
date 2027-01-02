#!/usr/bin/env python3
"""Read-only DataHub football CSV importer and Supabase comparison."""
from __future__ import annotations
import argparse, csv, json, os, re, sys, unicodedata, urllib.error, urllib.parse, urllib.request
from collections import Counter
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

API_TREE = "https://api.github.com/repos/datasets/football-datasets/git/trees/main?recursive=1"
RAW = "https://raw.githubusercontent.com/datasets/football-datasets/main/"
SB_URL = os.environ.get("SUPABASE_URL", "https://ieqwkcznmbvewtavbpbn.supabase.co").rstrip("/")
SB_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
OUT = Path(os.environ.get("CANCHA_DATAHUB_OUTPUT_DIR", "artifacts/cancha-datahub"))
LEAGUES = {
    "premier-league": ("E0", "Premier League"), "la-liga": ("SP1", "LaLiga"),
    "serie-a": ("I1", "Serie A"), "bundesliga": ("D1", "Bundesliga"),
    "ligue-1": ("F1", "Ligue 1"),
}
MAP = {
    "FTHG":"home_goals", "FTAG":"away_goals", "HS":"home_shots", "AS":"away_shots",
    "HST":"home_shots_on_target", "AST":"away_shots_on_target", "HF":"home_fouls",
    "AF":"away_fouls", "HC":"home_corners", "AC":"away_corners", "HY":"home_yellow",
    "AY":"away_yellow", "HR":"home_red", "AR":"away_red", "HTHG":"home_ht_goals",
    "HTAG":"away_ht_goals",
}
DB_FIELDS = [
    "id","league_code","league_name","season","match_date","kickoff_time","home_team","away_team",
    "home_goals","away_goals","home_shots","away_shots","home_shots_on_target","away_shots_on_target",
    "home_corners","away_corners","home_yellow","away_yellow","home_red","away_red","source","captured_at",
]

def norm_team(value: Any) -> str:
    value = unicodedata.normalize("NFKD", str(value or ""))
    value = "".join(c for c in value if not unicodedata.combining(c)).casefold()
    return re.sub(r"[^a-z0-9]+", "", value)

def season_name(code: str) -> str:
    if not re.fullmatch(r"\d{4}", code): raise ValueError(f"Bad season code: {code}")
    a,b = int(code[:2]),int(code[2:])
    start = 2000+a if a<50 else 1900+a
    end = 2000+b if b<50 else 1900+b
    if end < start: end += 100
    return f"{start}/{end%100:02d}"

def parse_date(value: str) -> str:
    for fmt in ("%Y-%m-%d","%d/%m/%Y","%d/%m/%y"):
        try: return datetime.strptime((value or "").strip(),fmt).date().isoformat()
        except ValueError: pass
    raise ValueError(f"Invalid date {value!r}")

def as_int(value: Any) -> int | None:
    if value is None or str(value).strip().upper() in ("","NA","N/A","NAN"): return None
    try: n=int(float(str(value).strip()))
    except (ValueError,TypeError): return None
    return n if n>=0 else None

def get_text(url: str) -> str:
    req=urllib.request.Request(url,headers={"User-Agent":"CANCHA-AI-data-audit/1.0","Accept":"application/vnd.github+json"})
    try:
        with urllib.request.urlopen(req,timeout=60) as r: return r.read().decode("utf-8-sig")
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"GET failed ({e.code}) for {url}: {e.read().decode('utf-8',errors='replace')[:300]}") from e

def discover_files() -> list[str]:
    tree=json.loads(get_text(API_TREE))
    if tree.get("truncated"): raise RuntimeError("GitHub tree truncated; incomplete inventory rejected.")
    paths=sorted(x["path"] for x in tree.get("tree",[])
        if x.get("type")=="blob" and re.fullmatch(r"datasets/(premier-league|la-liga|serie-a|bundesliga|ligue-1)/season-\d{4}\.csv",x.get("path","")))
    absent=[l for l in LEAGUES if not any(p.startswith(f"datasets/{l}/") for p in paths)]
    if absent: raise RuntimeError(f"Missing league folders: {absent}")
    return paths

def parse_csv(text: str,path: str,today: date|None=None) -> tuple[list[dict[str,Any]],dict[str,Any]]:
    m=re.fullmatch(r"datasets/([^/]+)/season-(\d{4})\.csv",path)
    if not m or m.group(1) not in LEAGUES: raise ValueError(f"Unexpected path {path}")
    slug,code=m.groups(); league,league_name=LEAGUES[slug]
    reader=csv.DictReader(text.splitlines())
    required={"Date","HomeTeam","AwayTeam","FTHG","FTAG"}
    if not reader.fieldnames or not required.issubset(reader.fieldnames): raise ValueError(f"Missing required fields in {path}")
    today=today or date.today(); rows=[]; skipped=Counter()
    for raw in reader:
        if not any((v or "").strip() for v in raw.values()): continue
        try: d=parse_date(raw.get("Date",""))
        except ValueError: skipped["invalid_date"]+=1; continue
        if date.fromisoformat(d)>today: skipped["future_or_unplayed"]+=1; continue
        home=(raw.get("HomeTeam") or "").strip(); away=(raw.get("AwayTeam") or "").strip()
        hg,ag=as_int(raw.get("FTHG")),as_int(raw.get("FTAG"))
        if not home or not away or hg is None or ag is None:
            skipped["missing_result_or_team"]+=1; continue
        row={"league_code":league,"league_name":league_name,"season":season_name(code),
             "match_date":d,"home_team":home,"away_team":away,"home_goals":hg,"away_goals":ag,
             "source":"datasets/football-datasets (football-data.co.uk)",
             "referee":(raw.get("Referee") or "").strip() or None}
        for source,target in MAP.items():
            if target not in row: row[target]=as_int(raw.get(source))
        rows.append(row)
    stats_fields=[v for v in MAP.values() if v not in ("home_goals","away_goals")]
    return rows,{"path":path,"season":season_name(code),"rows":len(rows),"skipped":dict(skipped),
        "columns_present":reader.fieldnames or [],
        "stat_coverage":{f:sum(r.get(f) is not None for r in rows) for f in stats_fields}}

def sb_get(table: str,select: str,order: str) -> list[dict[str,Any]]:
    if not SB_KEY: raise RuntimeError("Set SUPABASE_SERVICE_ROLE_KEY to compare. Importer never writes to Supabase.")
    rows=[]; offset=0
    while True:
        q=urllib.parse.urlencode({"select":select,"order":order,"limit":"1000","offset":str(offset)})
        req=urllib.request.Request(f"{SB_URL}/rest/v1/{table}?{q}",headers={
            "apikey":SB_KEY,"Authorization":f"Bearer {SB_KEY}","Accept":"application/json"})
        try:
            with urllib.request.urlopen(req,timeout=60) as r: page=json.loads(r.read().decode())
        except urllib.error.HTTPError as e:
            raise RuntimeError(f"Supabase read {table} failed ({e.code}): {e.read().decode(errors='replace')[:300]}") from e
        if not isinstance(page,list): raise RuntimeError(f"Unexpected {table} response")
        rows.extend(page)
        if len(page)<1000: return rows
        offset+=1000

def match_key(row: dict[str,Any],aliases: dict[tuple[str,str],str]) -> tuple[str,...]:
    league=str(row.get("league_code") or "")
    def ident(team: str) -> str:
        alias=aliases.get((league,norm_team(team)))
        return "id:"+alias if alias else "name:"+norm_team(team)
    return (league,str(row.get("season") or ""),str(row.get("match_date") or "")[:10],
            ident(str(row.get("home_team") or "")),ident(str(row.get("away_team") or "")))

def compare(source: list[dict[str,Any]],db: list[dict[str,Any]],aliases: dict[tuple[str,str],str]) -> dict[str,Any]:
    si={}; di={}; dup_s=dup_d=0
    for r in source:
        k=match_key(r,aliases)
        if k in si: dup_s+=1
        else: si[k]=r
    for r in db:
        k=match_key(r,aliases)
        if k in di: dup_d+=1
        else: di[k]=r
    common=set(si)&set(di); only_s=set(si)-set(di); only_d=set(di)-set(si)
    conflicts=[]; stat_diff=Counter()
    for k in common:
        a,b=si[k],di[k]
        for f in ("home_goals","away_goals"):
            if as_int(a.get(f))!=as_int(b.get(f)):
                conflicts.append({"key":list(k),"field":f,"datahub":a.get(f),"supabase":b.get(f)})
        for f in ("home_shots","away_shots","home_shots_on_target","away_shots_on_target",
                  "home_corners","away_corners","home_yellow","away_yellow","home_red","away_red"):
            x,y=as_int(a.get(f)),as_int(b.get(f))
            if x is not None and y is not None and x!=y: stat_diff[f]+=1
    def counts(keys): return dict(sorted(Counter(k[0] for k in keys).items()))
    return {"source_unique_matches":len(si),"supabase_unique_matches":len(di),"matched_matches":len(common),
        "datahub_only_candidates":len(only_s),"supabase_only_matches":len(only_d),
        "matched_by_competition":counts(common),"datahub_only_by_competition":counts(only_s),
        "supabase_only_by_competition":counts(only_d),"duplicate_source_rows":dup_s,"duplicate_supabase_rows":dup_d,
        "score_conflict_count":len(conflicts),"score_conflicts_sample":conflicts[:200],
        "stat_value_differences_by_field":dict(sorted(stat_diff.items())),
        "policy":"read-only comparison; no insert, update, delete, merge or overwrite"}

def run(output: Path=OUT,with_db: bool=True,today: date|None=None) -> dict[str,Any]:
    paths=discover_files(); all_rows=[]; file_reports=[]
    for p in paths:
        rows,report=parse_csv(get_text(RAW+p),p,today)
        all_rows.extend(rows); file_reports.append(report)
    all_rows.sort(key=lambda r:(r["league_code"],r["match_date"],r["home_team"],r["away_team"]))
    output.mkdir(parents=True,exist_ok=True)
    fields=["league_code","league_name","season","match_date","home_team","away_team","home_goals","away_goals",
        "home_shots","away_shots","home_shots_on_target","away_shots_on_target","home_fouls","away_fouls",
        "home_corners","away_corners","home_yellow","away_yellow","home_red","away_red",
        "home_ht_goals","away_ht_goals","referee","source"]
    with (output/"datahub_matches_normalized.csv").open("w",newline="",encoding="utf-8") as f:
        w=csv.DictWriter(f,fieldnames=fields,extrasaction="ignore"); w.writeheader(); w.writerows(all_rows)
    by_league=Counter(r["league_code"] for r in all_rows)
    by_season=Counter(f'{r["league_code"]}|{r["season"]}' for r in all_rows)
    report={"source_repository":"https://github.com/datasets/football-datasets",
        "upstream_source":"https://www.football-data.co.uk/","generated_at_utc":datetime.now(timezone.utc).isoformat(),
        "source_files":len(paths),"normalized_match_rows":len(all_rows),
        "rows_by_competition":dict(sorted(by_league.items())),
        "rows_by_competition_season":dict(sorted(by_season.items())),
        "date_range":{"first":min((r["match_date"] for r in all_rows),default=None),
                      "last":max((r["match_date"] for r in all_rows),default=None)},
        "file_quality":file_reports,"comparison":None,
        "safety":"No Supabase write operation exists in this importer."}
    if with_db:
        aliases_rows=sb_get("equipo_alias","hist_league,hist_team,equipo_id","hist_league.asc,hist_team.asc")
        aliases={(str(r["hist_league"]),norm_team(r["hist_team"])):str(r["equipo_id"])
                 for r in aliases_rows if r.get("hist_league") and r.get("hist_team") and r.get("equipo_id") is not None}
        db=sb_get("historical_matches",",".join(DB_FIELDS),"match_date.asc,id.asc")
        report["comparison"]=compare(all_rows,db,aliases)
    (output/"datahub_audit_report.json").write_text(json.dumps(report,indent=2,ensure_ascii=False),encoding="utf-8")
    return report

def main() -> int:
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--no-supabase",action="store_true",help="Download and normalize only.")
    p.add_argument("--output-dir",type=Path,default=OUT); args=p.parse_args()
    try:
        r=run(args.output_dir,not args.no_supabase)
        print(json.dumps({k:r[k] for k in ("source_files","normalized_match_rows","rows_by_competition","date_range","comparison")},indent=2,ensure_ascii=False))
        return 0
    except Exception as e:
        print(f"DataHub audit failed: {e}",file=sys.stderr); return 1
if __name__=="__main__": raise SystemExit(main())
