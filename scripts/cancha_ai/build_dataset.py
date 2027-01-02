#!/usr/bin/env python3
"""Build a leakage-safe CANCHA AI v1 match dataset using only Python stdlib."""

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
from collections import defaultdict
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

BASE_URL = os.environ.get("SUPABASE_URL", "https://ieqwkcznmbvewtavbpbn.supabase.co").rstrip("/")
API_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
PAGE_SIZE = int(os.environ.get("CANCHA_AI_PAGE_SIZE", "1000"))
OUTPUT_DIR = Path(os.environ.get("CANCHA_AI_OUTPUT_DIR", "artifacts/cancha-ai"))

SOURCE_COLUMNS = [
    "id", "league_code", "league_name", "season", "match_date", "kickoff_time",
    "home_team", "away_team", "home_goals", "away_goals",
    "home_shots", "away_shots", "home_shots_on_target", "away_shots_on_target",
    "home_corners", "away_corners", "home_yellow", "away_yellow",
    "home_red", "away_red", "source", "captured_at",
]
METRICS = ("goals_for", "goals_against", "shots", "shots_on_target", "corners", "cards", "fouls")
WINDOWS = (5, 10, 12)

# Exact, manually reviewed historical spellings only; never fuzzy-match teams.
TEAM_ALIAS_OVERRIDES = {
    "E0": {"manchestercity": "mancity", "manchesterunited": "manunited", "tottenhamhotspur": "tottenham"},
    "SP1": {"villareal": "villarreal", "atleticodemadrid": "athmadrid", "atleticomadrid": "athmadrid",
            "clubatleticodemadrid": "athmadrid", "athleticbilbao": "athbilbao", "athleticclub": "athbilbao",
            "athleticclubdebilbao": "athbilbao", "deportivoalaves": "alaves",
            "realbetisbalompie": "betis", "realsociedad": "sociedad", "rcdespanol": "espanol"},
    "I1": {"fcinternazionalemilano": "inter", "internazionalemilano": "inter", "asroma": "roma",
           "acmilan": "milan", "sscnapoli": "napoli"},
    "D1": {"borussiadortmund": "dortmund", "fcbayernmunchen": "bayernmunich",
           "vfbstuttgart": "stuttgart", "borussiamonchengladbach": "mgladbach"},
    "F1": {"parissg": "parissaintgermain", "psg": "parissaintgermain",
           "saintetienne": "saintetienne", "stetienne": "saintetienne",
           "olympiquemarseille": "marseille", "olympiquelyonnais": "lyon",
           "asmonaco": "monaco", "losclille": "lille", "ogcnice": "nice",
           "stadederennais": "rennes", "fcnantes": "nantes", "toulousefc": "toulouse",
           "girondinsdebordeaux": "bordeaux", "montpellierhsc": "montpellier",
           "staderemims": "reims", "rclens": "lens", "fclorient": "lorient",
           "stadebrestois": "brest", "rcstrasbourg": "strasbourg", "fcmetz": "metz",
           "estactroyes": "troyes", "ajauxerre": "auxerre", "smcaen": "caen",
           "fcsochaux": "sochaux", "lehavreac": "lehavre"},
    "UNL": {"turkey": "turkiye", "czechrepublic": "czechia",
            "republicofireland": "ireland", "bosniaherzegovina": "bosniaandherzegovina",
            "macedonia": "northmacedonia"},
}


def parse_date(value: Any) -> date:
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    return date.fromisoformat(str(value)[:10])


def as_number(value: Any) -> int | None:
    if value is None or value == "":
        return None
    try:
        number = int(value)
    except (TypeError, ValueError):
        return None
    return number if number >= 0 else None


def normalize_team_name(name: str) -> str:
    value = unicodedata.normalize("NFKD", str(name or ""))
    value = "".join(char for char in value if not unicodedata.combining(char)).casefold()
    return re.sub(r"[^a-z0-9]+", "", value)


def canonical_team_key(league: str, name: str) -> str:
    normalized = normalize_team_name(name)
    return TEAM_ALIAS_OVERRIDES.get(league, {}).get(normalized, normalized)


# Conflicting alias IDs are deliberately not resolved automatically.
ALIAS_MAP_CONFLICTS: dict[tuple[str, str], list[str]] = {}


def build_alias_map(alias_rows: list[dict[str, Any]]) -> tuple[dict[tuple[str, str], str], dict[tuple[str, str], list[str]]]:
    grouped: dict[tuple[str, str], set[str]] = defaultdict(set)
    for row in alias_rows:
        league, name, entity_id = row.get("hist_league"), row.get("hist_team"), row.get("equipo_id")
        if not league or not name or entity_id is None:
            continue
        grouped[(str(league), canonical_team_key(str(league), str(name)))].add(str(entity_id))
    conflicts = {key: sorted(ids) for key, ids in grouped.items() if len(ids) > 1}
    mapping = {key: next(iter(ids)) for key, ids in grouped.items() if len(ids) == 1}
    return mapping, conflicts


def team_identity(league: str, name: str, alias_map: dict[tuple[str, str], str]) -> str:
    normalized = normalize_team_name(name)
    canonical = canonical_team_key(league, name)
    key = (league, canonical)
    if key in ALIAS_MAP_CONFLICTS:
        # Fail closed: never merge two historical spellings when their alias IDs disagree.
        return f"name:{normalized}"
    alias_id = alias_map.get(key)
    return f"id:{alias_id}" if alias_id is not None else f"name:{canonical}"


def match_key(row: dict[str, Any], alias_map: dict[tuple[str, str], str]) -> tuple[str, str, str, str, str]:
    league = str(row.get("league_code") or "")
    return (
        league,
        str(row.get("season") or ""),
        str(row.get("match_date") or "")[:10],
        team_identity(league, str(row.get("home_team") or ""), alias_map),
        team_identity(league, str(row.get("away_team") or ""), alias_map),
    )


def duplicate_signature(row: dict[str, Any]) -> tuple[tuple[str, str], ...]:
    ignored = {"id", "source", "captured_at", "home_team", "away_team"}
    return tuple(sorted((str(key), json.dumps(value, sort_keys=True, ensure_ascii=False)) for key, value in row.items() if key not in ignored))


def valid_match(row: dict[str, Any]) -> bool:
    required = ("league_code", "season", "match_date", "home_team", "away_team")
    if any(not row.get(key) for key in required):
        return False
    hg, ag = as_number(row.get("home_goals")), as_number(row.get("away_goals"))
    return hg is not None and ag is not None and bool(str(row["home_team"]).strip()) and bool(str(row["away_team"]).strip())


def team_record(row: dict[str, Any], side: str) -> dict[str, Any]:
    other = "away" if side == "home" else "home"
    gf = as_number(row.get(f"{side}_goals"))
    ga = as_number(row.get(f"{other}_goals"))
    shots = as_number(row.get(f"{side}_shots"))
    sot = as_number(row.get(f"{side}_shots_on_target"))
    corners = as_number(row.get(f"{side}_corners"))
    yellow = as_number(row.get(f"{side}_yellow"))
    red = as_number(row.get(f"{side}_red"))
    cards = yellow + red if yellow is not None and red is not None else None
    fouls = as_number(row.get(f"{side}_fouls"))
    total_goals = gf + ga if gf is not None and ga is not None else None
    return {
        "date": parse_date(row["match_date"]),
        "venue": "home" if side == "home" else "away",
        "goals_for": gf,
        "goals_against": ga,
        "shots": shots,
        "shots_on_target": sot,
        "corners": corners,
        "cards": cards,
        "fouls": fouls,
        "over_1_5": int(total_goals >= 2) if total_goals is not None else None,
        "over_2_5": int(total_goals >= 3) if total_goals is not None else None,
        "btts": int(gf > 0 and ga > 0) if gf is not None and ga is not None else None,
    }


def summarize(records: list[dict[str, Any]], prefix: str) -> dict[str, Any]:
    out: dict[str, Any] = {f"{prefix}_n_games": len(records)}
    for metric in METRICS:
        values = [r[metric] for r in records if r.get(metric) is not None]
        out[f"{prefix}_{metric}_n"] = len(values)
        out[f"{prefix}_{metric}_avg"] = round(sum(values) / len(values), 4) if values else None
    for label in ("over_1_5", "over_2_5", "btts"):
        values = [r[label] for r in records if r.get(label) is not None]
        out[f"{prefix}_{label}_n"] = len(values)
        out[f"{prefix}_{label}_rate"] = round(sum(values) / len(values), 4) if values else None
    return out


def team_features(history: list[dict[str, Any]], venue: str, cutoff: date, prefix: str) -> dict[str, Any]:
    eligible = [r for r in history if r["date"] < cutoff]
    eligible.sort(key=lambda r: r["date"])
    out: dict[str, Any] = {}
    for window in WINDOWS:
        recent = eligible[-window:]
        out.update(summarize(recent, f"{prefix}_last{window}"))
        venue_recent = [r for r in eligible if r["venue"] == venue][-window:]
        out.update(summarize(venue_recent, f"{prefix}_{venue}_last{window}"))
    out[f"{prefix}_days_since_last"] = (cutoff - eligible[-1]["date"]).days if eligible else None
    return out


def build_dataset(
    rows: list[dict[str, Any]],
    alias_map: dict[tuple[str, str], str] | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    alias_map = alias_map or {}
    valid, invalid = [], 0
    seen: dict[tuple[str, str, str, str, str], dict[str, Any]] = {}
    conflict_keys: set[tuple[str, str, str, str, str]] = set()
    exact_duplicates = 0
    for row in rows:
        if not valid_match(row):
            invalid += 1
            continue
        key = match_key(row, alias_map)
        if key in seen:
            if duplicate_signature(seen[key]) != duplicate_signature(row):
                conflict_keys.add(key)
            else:
                exact_duplicates += 1
            continue
        seen[key] = row

    valid = [row for key, row in seen.items() if key not in conflict_keys]
    valid.sort(key=lambda r: (str(r["league_code"]), parse_date(r["match_date"]), str(r.get("kickoff_time") or ""), int(r.get("id") or 0)))
    histories: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    output: list[dict[str, Any]] = []
    by_league: dict[str, int] = defaultdict(int)
    by_league_season: dict[str, int] = defaultdict(int)

    # Process date batches: all fixtures on a date are featured before any same-day
    # result is added to history, preventing same-day cross-fixture leakage.
    index = 0
    while index < len(valid):
        league = str(valid[index]["league_code"])
        day = parse_date(valid[index]["match_date"])
        batch = []
        while index < len(valid) and str(valid[index]["league_code"]) == league and parse_date(valid[index]["match_date"]) == day:
            batch.append(valid[index])
            index += 1

        for row in batch:
            home, away = str(row["home_team"]).strip(), str(row["away_team"]).strip()
            home_history = histories[(league, team_identity(league, home, alias_map))]
            away_history = histories[(league, team_identity(league, away, alias_map))]
            features = {
                "match_id_source": row.get("id"),
                "league_code": league,
                "league_name": row.get("league_name"),
                "season": row.get("season"),
                "match_date": str(row["match_date"])[:10],
                "kickoff_time": row.get("kickoff_time"),
                "home_team": home,
                "away_team": away,
                "cutoff_rule": "strictly_before_match_date",
            }
            features.update(team_features(home_history, "home", day, "home"))
            features.update(team_features(away_history, "away", day, "away"))

            hg, ag = as_number(row.get("home_goals")), as_number(row.get("away_goals"))
            total = hg + ag
            features.update({
                "label_home_goals": hg,
                "label_away_goals": ag,
                "label_total_goals": total,
                "label_result": "H" if hg > ag else ("A" if ag > hg else "D"),
                "label_over_1_5": int(total >= 2),
                "label_over_2_5": int(total >= 3),
                "label_btts": int(hg > 0 and ag > 0),
            })
            for metric, source_metric in (
                ("shots", "shots"), ("shots_on_target", "shots_on_target"),
                ("corners", "corners"), ("yellow", "yellow"), ("red", "red"),
                ("fouls", "fouls"),
            ):
                features[f"label_home_{metric}"] = as_number(row.get(f"home_{source_metric}"))
                features[f"label_away_{metric}"] = as_number(row.get(f"away_{source_metric}"))
            output.append(features)
            by_league[league] += 1
            by_league_season[f"{league}|{row.get('season') or 'unknown'}"] += 1

        # Add the whole date batch only after feature generation for that date.
        for row in batch:
            league_key = str(row["league_code"])
            histories[(league_key, team_identity(league_key, str(row["home_team"]), alias_map))].append(team_record(row, "home"))
            histories[(league_key, team_identity(league_key, str(row["away_team"]), alias_map))].append(team_record(row, "away"))

    manifest = {
        "dataset_version": "cancha-matches-v1",
        "source_table": "historical_matches",
        "source_rows": len(rows),
        "source_rows_by_provider": dict(sorted(__import__("collections").Counter(str(r.get("source") or "Supabase") for r in rows).items())),
        "valid_unique_matches": len(valid),
        "output_rows": len(output),
        "invalid_rows": invalid,
        "duplicate_rows_ignored": exact_duplicates,
        "conflicting_duplicate_keys": len(conflict_keys),
        "conflicting_matches_excluded": len(conflict_keys),
        "team_aliases_loaded": len(alias_map),
        "team_alias_coverage_by_competition": {
            league: {
                "unique_teams": len(teams),
                "mapped_teams": sum((league, canonical_team_key(league, team)) in alias_map for team in teams),
                "mapped_via_manual_override": sum(
                    normalize_team_name(team) != canonical_team_key(league, team)
                    and (league, canonical_team_key(league, team)) in alias_map for team in teams
                ),
                "canonicalized_teams_without_database_id": sum(
                    normalize_team_name(team) != canonical_team_key(league, team)
                    and (league, canonical_team_key(league, team)) not in alias_map
                    and (league, canonical_team_key(league, team)) not in ALIAS_MAP_CONFLICTS
                    for team in teams
                ),
                "ambiguous_teams": sorted(
                    team for team in teams if (league, canonical_team_key(league, team)) in ALIAS_MAP_CONFLICTS
                ),
                "unmapped_teams": sorted(
                    team for team in teams
                    if (league, canonical_team_key(league, team)) not in alias_map
                    and (league, canonical_team_key(league, team)) not in ALIAS_MAP_CONFLICTS
                ),
            }
            for league, teams in sorted({
                league: {str(r[side]).strip() for r in valid if r["league_code"] == league for side in ("home_team", "away_team")}
                for league in {str(r["league_code"]) for r in valid}
            }.items())
        },
        "team_alias_conflicts": {
            f"{league}|{team}": ids for (league, team), ids in sorted(ALIAS_MAP_CONFLICTS.items())
        },
        "rows_by_competition": dict(sorted(by_league.items())),
        "rows_by_competition_season": dict(sorted(by_league_season.items())),
        "date_range": {
            "first": min((str(r["match_date"])[:10] for r in valid), default=None),
            "last": max((str(r["match_date"])[:10] for r in valid), default=None),
        },
        "cutoff_rule": "same competition; prior match_date strictly less than target match_date; same-day matches excluded",
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "feature_version": "team-form-v1",
        "labels": ["home_goals", "away_goals", "result", "over_1_5", "over_2_5", "btts", "team_stats"],
        "note": "Null statistics remain null; feature metrics carry independent sample counts.",
    }
    return output, manifest


def fetch_rest_table(table: str, select: str, order: str | None = None) -> list[dict[str, Any]]:
    if not API_KEY:
        raise RuntimeError("Set SUPABASE_SERVICE_ROLE_KEY in the environment; never commit it.")
    rows: list[dict[str, Any]] = []
    offset = 0
    while True:
        params = {"select": select, "limit": str(PAGE_SIZE), "offset": str(offset)}
        if order:
            params["order"] = order
        query = urllib.parse.urlencode(params)
        request = urllib.request.Request(
            f"{BASE_URL}/rest/v1/{table}?{query}",
            headers={"apikey": API_KEY, "Authorization": f"Bearer {API_KEY}", "Accept": "application/json"},
        )
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                page = json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"Supabase REST request for {table} failed ({exc.code}): {body[:500]}") from exc
        if not isinstance(page, list):
            raise RuntimeError(f"Unexpected response from {table}.")
        rows.extend(page)
        if len(page) < PAGE_SIZE:
            break
        offset += PAGE_SIZE
    return rows


def fetch_alias_map() -> dict[tuple[str, str], str]:
    global ALIAS_MAP_CONFLICTS
    aliases = fetch_rest_table("equipo_alias", "hist_league,hist_team,equipo_id", "hist_league.asc,hist_team.asc")
    mapping, conflicts = build_alias_map(aliases)
    ALIAS_MAP_CONFLICTS = conflicts
    return mapping


def fetch_all() -> list[dict[str, Any]]:
    return fetch_rest_table(
        "historical_matches",
        ",".join(SOURCE_COLUMNS),
        "match_date.asc,id.asc",
    )


def write_outputs(dataset: list[dict[str, Any]], manifest: dict[str, Any]) -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    csv_path = OUTPUT_DIR / "matches_dataset_v1.csv"
    manifest_path = OUTPUT_DIR / "dataset_manifest.json"
    quality_path = OUTPUT_DIR / "data_quality_report.json"
    columns = sorted({key for row in dataset for key in row})
    with csv_path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=columns)
        writer.writeheader()
        writer.writerows(dataset)
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    label_columns = [c for c in columns if c.startswith("label_")]
    coverage_by_competition = {}
    for league in sorted({str(row["league_code"]) for row in dataset}):
        subset = [row for row in dataset if str(row["league_code"]) == league]
        coverage_by_competition[league] = {
            "rows": len(subset),
            "labels": {column: sum(row.get(column) is not None for row in subset) for column in label_columns},
        }
    quality = {
        "rows": len(dataset),
        "feature_columns": len([c for c in columns if not c.startswith("label_")]),
        "label_columns": len(label_columns),
        "label_coverage_by_competition": coverage_by_competition,
        "null_counts": {c: sum(row.get(c) is None for row in dataset) for c in columns},
        "competitions": manifest["rows_by_competition"],
        "conflicting_duplicate_keys": manifest["conflicting_duplicate_keys"],
    }
    quality_path.write_text(json.dumps(quality, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps({"csv": str(csv_path), "manifest": str(manifest_path), "quality": str(quality_path), "rows": len(dataset)}, indent=2))


def include_datahub_season(league: str, season: str) -> bool:
    """Keep only seasons not already covered by Supabase in that competition."""
    try:
        season_start = int(str(season).split("/", 1)[0])
    except (TypeError, ValueError):
        return False
    if league == "F1":
        return season_start <= 2025  # Supabase only has Ligue 1 2026/27.
    return league in {"E0", "SP1", "I1", "D1"} and season_start <= 2023


def fetch_datahub_history() -> list[dict[str, Any]]:
    """Fetch only competition-seasons absent from Supabase; never duplicate recent coverage."""
    from import_datahub import discover_files, get_text, parse_csv

    rows: list[dict[str, Any]] = []
    raw_base = "https://raw.githubusercontent.com/datasets/football-datasets/main/"
    for path in discover_files():
        parsed, _ = parse_csv(get_text(raw_base + path), path)
        for row in parsed:
            if include_datahub_season(str(row.get("league_code") or ""), str(row.get("season") or "")):
                row["kickoff_time"] = None
                rows.append(row)
    return rows


def main() -> int:
    try:
        rows = fetch_all()
        datahub_rows: list[dict[str, Any]] = []
        if os.environ.get("CANCHA_AI_INCLUDE_DATAHUB", "false").strip().lower() in {"1", "true", "yes"}:
            datahub_rows = fetch_datahub_history()
            rows.extend(datahub_rows)
        aliases = fetch_alias_map()
        dataset, manifest = build_dataset(rows, aliases)
        manifest["datahub_historical_rows_added_to_memory_only"] = len(datahub_rows)
        manifest["datahub_policy"] = "E0/SP1/I1/D1 through 2023/24 and F1 through 2025/26; competition-seasons already covered by Supabase excluded; no database writes"
        write_outputs(dataset, manifest)
        return 0
    except Exception as exc:
        print(f"CANCHA AI dataset build failed: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
