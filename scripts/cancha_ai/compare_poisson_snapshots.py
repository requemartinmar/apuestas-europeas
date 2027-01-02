#!/usr/bin/env python3
"""Leakage-safe comparison of CANCHA ML candidates against settled Poisson v1 snapshots."""
from __future__ import annotations

import csv
import json
import os
import sys
import urllib.parse
import urllib.request
import unicodedata
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from sklearn.metrics import brier_score_loss, log_loss

from train_models import INPUT, MIN_TRAIN, make_features, pipe, num

BASE_URL = os.environ.get("SUPABASE_URL", "https://ieqwkcznmbvewtavbpbn.supabase.co").rstrip("/")
API_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
OUT = Path(os.getenv("CANCHA_AI_TRAIN_OUTPUT", "artifacts/cancha-ai/training"))
PAGE_SIZE = 1000
COMPETITION_LEAGUES = {"39": "E0", "140": "SP1", "135": "I1", "78": "D1", "2": "CL"}
RESULT_ORDER = ("A", "D", "H")
BINARY_MARKETS = {
    "over_1_5": ("label_over_1_5", "over_1_5_pct"),
    "over_2_5": ("label_over_2_5", "over_2_5_pct"),
    "btts": ("label_btts", "btts_pct"),
}


def norm(value: str) -> str:
    value = unicodedata.normalize("NFKD", str(value or ""))
    value = "".join(c for c in value if not unicodedata.combining(c)).casefold()
    return "".join(c for c in value if c.isalnum())


def fetch_table(table: str, select: str, filters: dict[str, str] | None = None) -> list[dict]:
    if not API_KEY:
        raise RuntimeError("SUPABASE_SERVICE_ROLE_KEY is required for read-only snapshot comparison")
    result, offset = [], 0
    while True:
        params = {"select": select, "limit": str(PAGE_SIZE), "offset": str(offset)}
        params.update(filters or {})
        url = f"{BASE_URL}/rest/v1/{table}?{urllib.parse.urlencode(params)}"
        req = urllib.request.Request(url, headers={
            "apikey": API_KEY, "Authorization": f"Bearer {API_KEY}", "Accept": "application/json"
        })
        with urllib.request.urlopen(req, timeout=60) as response:
            page = json.loads(response.read().decode("utf-8"))
        if not isinstance(page, list):
            raise RuntimeError(f"Unexpected response from {table}")
        result.extend(page)
        if len(page) < PAGE_SIZE:
            return result
        offset += PAGE_SIZE


def snapshot_alias_lookup() -> dict[tuple[str, str], str]:
    teams = fetch_table("equipos", "id,nombre")
    aliases = fetch_table("equipo_alias", "equipo_id,hist_league,hist_team")
    by_id = {str(t["id"]): norm(t["nombre"]) for t in teams if t.get("nombre")}
    lookup = {}
    conflicts = set()
    for alias in aliases:
        league = str(alias.get("hist_league") or "")
        official = by_id.get(str(alias.get("equipo_id")))
        hist = norm(alias.get("hist_team") or "")
        if not (league and official and hist):
            continue
        key = (league, official)
        if key in conflicts:
            continue
        if key in lookup and lookup[key] != hist:
            lookup.pop(key, None)
            conflicts.add(key)
        else:
            lookup[key] = hist
    return lookup


def read_dataset() -> tuple[list[dict], list[str], np.ndarray]:
    with INPUT.open(newline="", encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle))
    if not rows:
        raise RuntimeError("Training dataset is empty")
    names, matrix = make_features(rows)
    return rows, names, matrix


def probability_snapshot(snapshot: dict, market: str):
    metrics = (snapshot.get("prediction_payload") or {}).get("metrics") or {}
    if market == "1x2":
        values = [metrics.get("away_win_pct"), metrics.get("draw_pct"), metrics.get("home_win_pct")]
    else:
        _, field = BINARY_MARKETS[market]
        values = [metrics.get(field)]
    if any(v is None for v in values):
        return None
    values = np.asarray([float(v) / 100.0 for v in values], dtype=float)
    if not np.all(np.isfinite(values)):
        return None
    if market == "1x2":
        total = values.sum()
        if total <= 0:
            return None
        values = values / total
    return values


def actual_result(snapshot: dict):
    actual = snapshot.get("actual_payload") or {}
    hg, ag = num(actual.get("home_goals")), num(actual.get("away_goals"))
    if hg is None or ag is None:
        return None
    return ("H" if hg > ag else "A" if ag > hg else "D"), int(hg + ag >= 2), int(hg + ag >= 3), int(hg > 0 and ag > 0)


def score_market(y, candidate, current, market: str) -> dict:
    y = np.asarray(y)
    candidate = np.asarray(candidate)
    current = np.asarray(current)
    if market == "1x2":
        yi = np.asarray([RESULT_ORDER.index(v) for v in y], dtype=int)
        onehot = np.eye(3)[yi]
        cand_brier = float(np.mean(np.sum((candidate - onehot) ** 2, axis=1)))
        curr_brier = float(np.mean(np.sum((current - onehot) ** 2, axis=1)))
        cand_loss = float(log_loss(yi, candidate, labels=[0, 1, 2]))
        curr_loss = float(log_loss(yi, current, labels=[0, 1, 2]))
    else:
        yi = np.asarray(y, dtype=int)
        cand_brier = float(brier_score_loss(yi, candidate))
        curr_brier = float(brier_score_loss(yi, current))
        cand_loss = float(log_loss(yi, np.clip(candidate, 1e-7, 1 - 1e-7), labels=[0, 1]))
        curr_loss = float(log_loss(yi, np.clip(current, 1e-7, 1 - 1e-7), labels=[0, 1]))
    return {
        "n": int(len(y)),
        "candidate_brier": cand_brier,
        "poisson_v1_brier": curr_brier,
        "candidate_log_loss": cand_loss,
        "poisson_v1_log_loss": curr_loss,
        "candidate_beats_poisson_v1": bool(cand_brier < curr_brier and cand_loss <= curr_loss),
    }


def main() -> int:
    rows, feature_names, X = read_dataset()
    snapshots = fetch_table(
        "cancha_prediction_snapshots",
        "competition_id,kickoff_at,home_team,away_team,prediction_payload,actual_payload",
        {"model_version": "eq.cancha-poisson-v1", "status": "eq.SETTLED", "order": "kickoff_at.asc"},
    )
    aliases = snapshot_alias_lookup()

    by_fixture = {}
    for league in set(COMPETITION_LEAGUES.values()):
        for i, row in enumerate(rows):
            if row.get("league_code") == league:
                key = (league, str(row.get("match_date", ""))[:10], norm(row.get("home_team", "")), norm(row.get("away_team", "")))
                by_fixture.setdefault(key, []).append(i)

    targets = []
    skipped = defaultdict(int)
    for snap in snapshots:
        league = COMPETITION_LEAGUES.get(str(snap.get("competition_id")))
        if not league:
            skipped["unknown_competition"] += 1
            continue
        kickoff = str(snap.get("kickoff_at") or "")
        day = kickoff[:10]
        home = aliases.get((league, norm(snap.get("home_team", ""))), norm(snap.get("home_team", "")))
        away = aliases.get((league, norm(snap.get("away_team", ""))), norm(snap.get("away_team", "")))
        matches = by_fixture.get((league, day, home, away), [])
        if len(matches) != 1:
            skipped["fixture_not_uniquely_matched"] += 1
            continue
        truth = actual_result(snap)
        if truth is None:
            skipped["missing_actual_score"] += 1
            continue
        targets.append((snap, league, day, matches[0], truth))

    predictions = {league: defaultdict(lambda: {"y": [], "candidate": [], "current": []}) for league in COMPETITION_LEAGUES.values()}
    grouped = defaultdict(list)
    for item in targets:
        grouped[(item[1], item[2])].append(item)

    for (league, day), batch in sorted(grouped.items()):
        league_indices = [i for i, row in enumerate(rows) if row.get("league_code") == league]
        train_indices = [i for i in league_indices if str(rows[i].get("match_date", ""))[:10] < day]
        if len(train_indices) < MIN_TRAIN:
            skipped[f"{league}_insufficient_prior_history"] += len(batch)
            continue
        for market in ("1x2", *BINARY_MARKETS):
            if market == "1x2":
                usable = [i for i in train_indices if rows[i].get("label_result") in RESULT_ORDER]
                if len(usable) < MIN_TRAIN or set(rows[i]["label_result"] for i in usable) != set(RESULT_ORDER):
                    skipped[f"{league}_{market}_insufficient_training"] += len(batch)
                    continue
                y_train = np.asarray([rows[i]["label_result"] for i in usable])
                model = pipe("logistic").fit(X[usable], y_train)
                raw = model.predict_proba(X[[item[3] for item in batch]])
                class_index = {c: j for j, c in enumerate(model.named_steps["model"].classes_)}
                cand = np.column_stack([raw[:, class_index[c]] for c in RESULT_ORDER])
            else:
                label, _ = BINARY_MARKETS[market]
                usable = [i for i in train_indices if num(rows[i].get(label)) is not None]
                y_train = np.asarray([int(num(rows[i][label])) for i in usable])
                if len(usable) < MIN_TRAIN or len(np.unique(y_train)) < 2:
                    skipped[f"{league}_{market}_insufficient_training"] += len(batch)
                    continue
                model = pipe("logistic").fit(X[usable], y_train)
                classes = list(model.named_steps["model"].classes_)
                cand = model.predict_proba(X[[item[3] for item in batch]])[:, classes.index(1)]
            for j, (snap, _, _, _, truth) in enumerate(batch):
                current = probability_snapshot(snap, market)
                if current is None:
                    skipped[f"{league}_{market}_missing_current_probability"] += 1
                    continue
                y = truth[0] if market == "1x2" else truth[{"over_1_5": 1, "over_2_5": 2, "btts": 3}[market]]
                predictions[league][market]["y"].append(y)
                predictions[league][market]["candidate"].append(cand[j])
                predictions[league][market]["current"].append(current if market == "1x2" else current[0])

    report = {
        "version": "cancha-ai-vs-poisson-v1-snapshot-v1",
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "snapshots_settled": len(snapshots),
        "fixtures_matched_to_historical_dataset": len(targets),
        "comparison_rule": "For each competition and kickoff date, fit only on rows strictly before that date; same-day fixtures excluded; compare on the same settled snapshots.",
        "feature_count": len(feature_names),
        "skipped": dict(sorted(skipped.items())),
        "competitions": {},
    }
    for league, markets in predictions.items():
        entry = {}
        for market, values in markets.items():
            if values["y"]:
                entry[market] = score_market(values["y"], values["candidate"], values["current"], market)
            else:
                entry[market] = {"status": "insufficient_comparable_snapshots"}
        report["competitions"][league] = entry
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "poisson_v1_snapshot_comparison.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"CANCHA AI snapshot comparison failed: {exc}", file=sys.stderr)
        raise SystemExit(1)
