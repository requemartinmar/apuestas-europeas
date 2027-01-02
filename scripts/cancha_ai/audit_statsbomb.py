#!/usr/bin/env python3
"""Read-only coverage and fixture-overlap audit for StatsBomb Open Data.

This is an audit/export-preparation tool only. It never writes to Supabase.
"""
from __future__ import annotations

import json
import os
import re
import sys
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

BASE = "https://raw.githubusercontent.com/hudl/open-data/master/data/"
SUPABASE_URL = os.environ.get("SUPABASE_URL", "https://ieqwkcznmbvewtavbpbn.supabase.co").rstrip("/")
SUPABASE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
OUT = Path(os.environ.get("CANCHA_STATSBOMB_OUTPUT_DIR", "artifacts/cancha-statsbomb"))
COMPETITIONS = {
    2: "E0", 7: "F1", 9: "D1", 11: "SP1", 12: "I1", 16: "CL",
}
NAMES = {
    "E0": "Premier League", "F1": "Ligue 1", "D1": "Bundesliga",
    "SP1": "LaLiga", "I1": "Serie A", "CL": "Champions League",
}


def get_json(url: str) -> Any:
    request = urllib.request.Request(url, headers={"User-Agent": "CANCHA-AI-StatsBomb-audit/1.0"})
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"GET {url} failed ({exc.code}): {exc.read().decode('utf-8', errors='replace')[:300]}") from exc


def norm_team(value: str) -> str:
    value = unicodedata.normalize("NFKD", str(value or ""))
    value = "".join(c for c in value if not unicodedata.combining(c)).casefold()
    return re.sub(r"[^a-z0-9]+", "", value)


def normalize_season(value: str) -> str:
    match = re.fullmatch(r"(\d{4})/(\d{4})", str(value or "").strip())
    if not match:
        return str(value or "").strip()
    return f"{match.group(1)}/{match.group(2)[-2:]}"


def team_identity(league: str, team: str, aliases: dict[tuple[str, str], str]) -> str:
    alias = aliases.get((league, norm_team(team)))
    return "id:" + alias if alias else "name:" + norm_team(team)


def fixture_key(row: dict[str, Any], aliases: dict[tuple[str, str], str]) -> tuple[str, ...]:
    league = str(row.get("league_code") or "")
    return (
        league,
        normalize_season(str(row.get("season") or "")),
        str(row.get("match_date") or "")[:10],
        team_identity(league, str(row.get("home_team") or ""), aliases),
        team_identity(league, str(row.get("away_team") or ""), aliases),
    )


def fetch_supabase(table: str, select: str, order: str) -> list[dict[str, Any]]:
    if not SUPABASE_KEY:
        raise RuntimeError("Set SUPABASE_SERVICE_ROLE_KEY for the read-only comparison; never commit it.")
    rows: list[dict[str, Any]] = []
    offset = 0
    while True:
        query = urllib.parse.urlencode({"select": select, "order": order, "limit": "1000", "offset": str(offset)})
        request = urllib.request.Request(
            f"{SUPABASE_URL}/rest/v1/{table}?{query}",
            headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {SUPABASE_KEY}", "Accept": "application/json"},
        )
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                page = json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            raise RuntimeError(f"Supabase read {table} failed ({exc.code}): {exc.read().decode('utf-8', errors='replace')[:300]}") from exc
        if not isinstance(page, list):
            raise RuntimeError(f"Unexpected response from Supabase table {table}")
        rows.extend(page)
        if len(page) < 1000:
            return rows
        offset += 1000


def load_statsbomb_matches() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    catalogue = get_json(BASE + "competitions.json")
    matches: list[dict[str, Any]] = []
    coverage: dict[str, dict[str, Any]] = defaultdict(lambda: {"seasons": {}, "matches": 0, "matches_with_360": 0})
    for item in catalogue:
        comp_id = item.get("competition_id")
        if comp_id not in COMPETITIONS or item.get("competition_gender") != "male" or item.get("competition_youth"):
            continue
        league = COMPETITIONS[comp_id]
        season_id = item.get("season_id")
        season = normalize_season(str(item.get("season_name") or ""))
        path = f"matches/{comp_id}/{season_id}.json"
        rows = get_json(BASE + path)
        season_count = 0
        season_360 = 0
        for match in rows:
            home = (match.get("home_team") or {}).get("home_team_name")
            away = (match.get("away_team") or {}).get("away_team_name")
            day = match.get("match_date")
            if not (home and away and day):
                continue
            record = {
                "league_code": league, "league_name": NAMES[league], "season": season,
                "match_date": day, "home_team": home, "away_team": away,
                "statsbomb_match_id": match.get("match_id"),
                "statsbomb_competition_id": comp_id, "statsbomb_season_id": season_id,
                "match_available_360": bool(match.get("match_status_360") == "available"),
                "statsbomb_source": path,
            }
            matches.append(record)
            season_count += 1
            season_360 += int(record["match_available_360"])
        key = f"{league}|{season}"
        coverage[league]["seasons"][season] = {
            "matches": season_count, "matches_with_360": season_360,
            "match_file": path,
        }
        coverage[league]["matches"] += season_count
        coverage[league]["matches_with_360"] += season_360
    matches.sort(key=lambda r: (r["league_code"], r["match_date"], r["home_team"], r["away_team"]))
    return matches, dict(sorted(coverage.items()))


def compare(matches: list[dict[str, Any]], db: list[dict[str, Any]], aliases: dict[tuple[str, str], str]) -> dict[str, Any]:
    source_index = {fixture_key(row, aliases): row for row in matches}
    db_index = {fixture_key(row, aliases): row for row in db}
    overlap = set(source_index) & set(db_index)
    source_only = set(source_index) - set(db_index)
    db_only = set(db_index) - set(source_index)
    by_league = lambda keys: dict(sorted(Counter(key[0] for key in keys).items()))
    return {
        "statsbomb_matches": len(source_index),
        "supabase_matches": len(db_index),
        "exact_fixture_overlap": len(overlap),
        "statsbomb_only_candidates": len(source_only),
        "supabase_only_matches": len(db_only),
        "overlap_by_competition": by_league(overlap),
        "statsbomb_only_by_competition": by_league(source_only),
        "supabase_only_by_competition": by_league(db_only),
        "overlap_sample": [
            {"league_code": key[0], "season": key[1], "match_date": key[2],
             "home_identity": key[3], "away_identity": key[4],
             "statsbomb_match_id": source_index[key].get("statsbomb_match_id")}
            for key in sorted(overlap)[:50]
        ],
    }


def run() -> dict[str, Any]:
    matches, coverage = load_statsbomb_matches()
    aliases_rows = fetch_supabase("equipo_alias", "hist_league,hist_team,equipo_id", "hist_league.asc,hist_team.asc")
    aliases = {
        (str(row["hist_league"]), norm_team(str(row["hist_team"]))): str(row["equipo_id"])
        for row in aliases_rows if row.get("hist_league") and row.get("hist_team") and row.get("equipo_id") is not None
    }
    db = fetch_supabase(
        "historical_matches",
        "league_code,season,match_date,home_team,away_team",
        "match_date.asc",
    )
    report = {
        "source": "Hudl StatsBomb Open Data",
        "source_url": "https://github.com/hudl/open-data",
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "coverage_by_competition": coverage,
        "total_statsbomb_matches": len(matches),
        "comparison": compare(matches, db, aliases),
        "limitations": [
            "Coverage is selective and historical; it does not provide current 2024/25-2026/27 league match coverage.",
            "A fixture overlap is not proof that all event/player fields are present; inspect each event and lineup file before use.",
            "No fuzzy team matching is performed; unresolved names are not forced together.",
            "This script reads Supabase only and never inserts, updates, deletes, or changes schema.",
        ],
        "policy": "Research dataset only; do not merge StatsBomb samples into current-season team form or player averages without a separate, validated model.",
    }
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "statsbomb_coverage_audit.json").write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    (OUT / "statsbomb_matches.csv").write_text(
        "league_code,season,match_date,home_team,away_team,statsbomb_match_id,match_available_360\n" +
        "".join(",".join('"' + str(row.get(k, "")).replace('"', '""') + '"' for k in (
            "league_code", "season", "match_date", "home_team", "away_team", "statsbomb_match_id", "match_available_360"
        )) + "\n" for row in matches),
        encoding="utf-8",
    )
    return report


if __name__ == "__main__":
    try:
        result = run()
        print(json.dumps({
            "total_statsbomb_matches": result["total_statsbomb_matches"],
            "coverage_by_competition": result["coverage_by_competition"],
            "comparison": result["comparison"],
        }, indent=2, ensure_ascii=False))
    except Exception as exc:
        print(f"StatsBomb audit failed: {exc}", file=sys.stderr)
        raise SystemExit(1)
