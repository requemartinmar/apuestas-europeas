#!/usr/bin/env python3
"""Read-only coverage audit of StatsBomb Open Data for CANCHA AI.

Downloads competition/match metadata and a small event/lineup sample only.
Never writes to Supabase. If SUPABASE_SERVICE_ROLE_KEY is supplied, it performs
read-only exact-key comparison against historical_matches.
"""
from __future__ import annotations

import csv
import json
import os
import re
import sys
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

RAW = "https://raw.githubusercontent.com/hudl/open-data/master/"
API = "https://api.github.com/repos/hudl/open-data"
SB_URL = os.environ.get("SUPABASE_URL", "https://ieqwkcznmbvewtavbpbn.supabase.co").rstrip("/")
SB_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
OUT = Path(os.environ.get("CANCHA_STATSBOMB_OUTPUT_DIR", "artifacts/cancha-statsbomb"))
COMPETITIONS = {
    2: ("E0", "Premier League"),
    7: ("F1", "Ligue 1"),
    9: ("D1", "Bundesliga"),
    11: ("SP1", "LaLiga"),
    12: ("I1", "Serie A"),
    16: ("CL", "Champions League"),
}
DB_FIELDS = [
    "id", "league_code", "season", "match_date", "home_team", "away_team",
    "home_goals", "away_goals",
]


def get_json(url: str) -> Any:
    request = urllib.request.Request(
        url, headers={"User-Agent": "CANCHA-AI-StatsBomb-audit/1.0", "Accept": "application/json"}
    )
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"GET {url} failed ({exc.code}): {body[:250]}") from exc


def norm_team(value: Any) -> str:
    value = unicodedata.normalize("NFKD", str(value or ""))
    value = "".join(c for c in value if not unicodedata.combining(c)).casefold()
    return re.sub(r"[^a-z0-9]+", "", value)


def fetch_db(table: str, select: str, order: str) -> list[dict[str, Any]]:
    if not SB_KEY:
        raise RuntimeError("SUPABASE_SERVICE_ROLE_KEY not configured")
    rows: list[dict[str, Any]] = []
    offset = 0
    while True:
        query = urllib.parse.urlencode({"select": select, "order": order, "limit": "1000", "offset": str(offset)})
        request = urllib.request.Request(
            f"{SB_URL}/rest/v1/{table}?{query}",
            headers={"apikey": SB_KEY, "Authorization": f"Bearer {SB_KEY}", "Accept": "application/json"},
        )
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                page = json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"Supabase read {table} failed ({exc.code}): {body[:250]}") from exc
        if not isinstance(page, list):
            raise RuntimeError(f"Unexpected response from Supabase table {table}")
        rows.extend(page)
        if len(page) < 1000:
            return rows
        offset += 1000


def normalize_season(value: Any) -> str:
    match = re.fullmatch(r"(\\d{4})/(\\d{4})", str(value or "").strip())
    if not match:
        return str(value or "").strip()
    return f"{match.group(1)}/{match.group(2)[-2:]}"


def match_key(row: dict[str, Any], aliases: dict[tuple[str, str], str]) -> tuple[str, ...]:
    league = str(row.get("league_code") or "")
    def identity(team: str) -> str:
        alias = aliases.get((league, norm_team(team)))
        return "id:" + alias if alias else "name:" + norm_team(team)
    return (
        league, normalize_season(row.get("season")), str(row.get("match_date") or "")[:10],
        identity(str(row.get("home_team") or "")), identity(str(row.get("away_team") or "")),
    )


def summarize_events(events: list[dict[str, Any]]) -> dict[str, Any]:
    types = Counter(str(e.get("type", {}).get("name") or "unknown") for e in events)
    shots = [e for e in events if e.get("type", {}).get("name") == "Shot"]
    xg = [e for e in shots if isinstance(e.get("shot"), dict) and isinstance(e["shot"].get("statsbomb_xg"), (int, float))]
    players = {str(e.get("player", {}).get("id")) for e in events if e.get("player", {}).get("id") is not None}
    fouls = [e for e in events if e.get("type", {}).get("name") == "Foul Committed"]
    cards = []
    for event in events:
        foul = event.get("foul_committed") or {}
        bad = event.get("bad_behaviour") or {}
        card = foul.get("card") or bad.get("card")
        if card:
            cards.append(str(card.get("name") or "unknown"))
    goals = [e for e in shots if (e.get("shot") or {}).get("outcome", {}).get("name") == "Goal"]
    return {
        "event_count": len(events),
        "event_types": dict(sorted(types.items())),
        "shot_events": len(shots),
        "shots_with_xg": len(xg),
        "xg_sum": round(sum(float(e["shot"]["statsbomb_xg"]) for e in xg), 4),
        "goal_shots": len(goals),
        "fouls_committed_events": len(fouls),
        "card_events": len(cards),
        "unique_event_players": len(players),
    }


def summarize_lineups(lineups: list[dict[str, Any]]) -> dict[str, Any]:
    players = [p for team in lineups for p in team.get("lineup", [])]
    cards = [card for player in players for card in player.get("cards", [])]
    positions = [position for player in players for position in player.get("positions", [])]
    return {
        "teams_with_lineups": len(lineups),
        "players_in_lineups": len(players),
        "players_with_cards": len({p.get("player_id") for p in players if p.get("cards")}),
        "card_entries": len(cards),
        "position_intervals": len(positions),
        "players_with_minutes_intervals": len({p.get("player_id") for p in players if p.get("positions")}),
    }


def compare_with_supabase(source: list[dict[str, Any]], db: list[dict[str, Any]], aliases: dict[tuple[str, str], str]) -> dict[str, Any]:
    source_index = {match_key(r, aliases): r for r in source}
    db_index = {match_key(r, aliases): r for r in db}
    common = set(source_index) & set(db_index)
    conflicts = []
    for key in common:
        a, b = source_index[key], db_index[key]
        if a.get("home_score") is None or a.get("away_score") is None or b.get("home_goals") is None or b.get("away_goals") is None:
            continue
        if int(a["home_score"]) != int(b["home_goals"]) or int(a["away_score"]) != int(b["away_goals"]):
            conflicts.append({"key": list(key), "statsbomb": [a["home_score"], a["away_score"]], "supabase": [b["home_goals"], b["away_goals"]]})
    count = lambda keys: dict(sorted(Counter(k[0] for k in keys).items()))
    return {
        "statsbomb_matches": len(source_index),
        "supabase_matches": len(db_index),
        "exact_match_keys": len(common),
        "statsbomb_only_candidates": len(set(source_index) - set(db_index)),
        "supabase_only_matches": len(set(db_index) - set(source_index)),
        "exact_matches_by_competition": count(common),
        "statsbomb_only_by_competition": count(set(source_index) - set(db_index)),
        "score_conflicts": len(conflicts),
        "score_conflict_samples": conflicts[:50],
        "matching_policy": "competition + season + date + ordered home/away teams; normalized accents/punctuation and existing aliases only",
    }


def run() -> dict[str, Any]:
    catalog = get_json(RAW + "data/competitions.json")
    selected = [
        item for item in catalog
        if item.get("competition_id") in COMPETITIONS
        and item.get("competition_gender") == "male"
        and not item.get("competition_youth")
    ]
    match_rows: list[dict[str, Any]] = []
    season_reports = []
    event_samples = []
    for item in sorted(selected, key=lambda x: (x["competition_id"], x["season_name"])):
        comp_id, season_id = item["competition_id"], item["season_id"]
        code, name = COMPETITIONS[comp_id]
        path = f"data/matches/{comp_id}/{season_id}.json"
        matches = get_json(RAW + path)
        match_rows.extend({
            "league_code": code, "season": m.get("season", {}).get("season_name"),
            "match_date": m.get("match_date"), "home_team": m.get("home_team", {}).get("home_team_name"),
            "away_team": m.get("away_team", {}).get("away_team_name"),
            "home_score": m.get("home_score"), "away_score": m.get("away_score"),
            "match_id": m.get("match_id"), "match_status": m.get("match_status"),
        } for m in matches)
        available = [m for m in matches if m.get("match_status") == "available"]
        sample = [available[len(available) // 2]] if available else []
        for match in sample:
            mid = match["match_id"]
            sample_report: dict[str, Any] = {
                "competition": name, "season": item["season_name"], "match_id": mid,
                "match_date": match.get("match_date"), "home_team": match.get("home_team", {}).get("home_team_name"),
                "away_team": match.get("away_team", {}).get("away_team_name"),
            }
            try:
                events = get_json(RAW + f"data/events/{mid}.json")
                sample_report["events"] = summarize_events(events)
            except Exception as exc:
                sample_report["events_error"] = str(exc)[:250]
            try:
                lineups = get_json(RAW + f"data/lineups/{mid}.json")
                sample_report["lineups"] = summarize_lineups(lineups)
            except Exception as exc:
                sample_report["lineups_error"] = str(exc)[:250]
            event_samples.append(sample_report)
        season_reports.append({
            "competition": name, "league_code": code, "season": item["season_name"],
            "competition_id": comp_id, "season_id": season_id,
            "matches_listed": len(matches),
            "matches_marked_available": len(available),
            "matches_with_360": sum(m.get("match_status_360") == "available" for m in matches),
            "date_range": {
                "first": min((m.get("match_date") for m in matches if m.get("match_date")), default=None),
                "last": max((m.get("match_date") for m in matches if m.get("match_date")), default=None),
            },
            "distinct_teams": len({t for m in matches for t in (
                m.get("home_team", {}).get("home_team_name"), m.get("away_team", {}).get("away_team_name")
            ) if t}),
            "event_lineup_sample_count": len(sample),
        })
    report: dict[str, Any] = {
        "source": "Hudl StatsBomb Open Data",
        "source_url": "https://github.com/hudl/open-data",
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "scope": "male senior competitions mapped to CANCHA's five domestic leagues and Champions League",
        "catalog_competition_seasons": len(season_reports),
        "match_rows_listed": len(match_rows),
        "season_coverage": season_reports,
        "event_lineup_samples": event_samples,
        "match_comparison": None,
        "usage_note": "Research use; attribute StatsBomb and use its logo when publishing/sharing research or insights. Do not treat this dataset as a current-season feed.",
        "safety": "Read-only source audit. No Supabase writes. Event/lineup samples are one representative match per catalogued competition-season, not a full download.",
    }
    if SB_KEY:
        aliases_rows = fetch_db("equipo_alias", "hist_league,hist_team,equipo_id", "hist_league.asc,hist_team.asc")
        aliases = {
            (str(r["hist_league"]), norm_team(r["hist_team"])): str(r["equipo_id"])
            for r in aliases_rows if r.get("hist_league") and r.get("hist_team") and r.get("equipo_id") is not None
        }
        db = fetch_db("historical_matches", ",".join(DB_FIELDS), "match_date.asc,id.asc")
        report["match_comparison"] = compare_with_supabase(match_rows, db, aliases)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "statsbomb_audit_report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps({
        "catalog_competition_seasons": report["catalog_competition_seasons"],
        "match_rows_listed": report["match_rows_listed"],
        "season_coverage": season_reports,
        "match_comparison": report["match_comparison"],
    }, indent=2, ensure_ascii=False))
    return report


if __name__ == "__main__":
    try:
        run()
    except Exception as exc:
        print(f"StatsBomb audit failed: {exc}", file=sys.stderr)
        raise SystemExit(1)
