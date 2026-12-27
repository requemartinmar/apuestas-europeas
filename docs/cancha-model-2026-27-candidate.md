# CANCHA — candidate model 2026/27

## Status
This branch contains an isolated pure-TypeScript candidate model and unit tests. It is not imported by the active Edge Function and is not deployed.

Base branch: `feature/cancha-2.0-ui-20261220`  
Backup branch: `backup/pre-cancha-2026-27-model-20261227`

## Live implementation audit
Active Supabase Edge Function: `quant-telegram`, version 227.

The current implementation:
- Uses the last 12 score-valid team matches.
- Blends venue average (70%) and overall average (30%) when there are at least 3 venue matches.
- Estimates goals with a linear blend of own goals scored, opponent goals conceded and league home/away average.
- Estimates shots, shots on target, corners and cards using only each team's own average; opponent-conceded rates are not included.
- Uses Poisson for all four count markets.
- Treats yellow cards and red cards as equal single units.
- Has no separately validated per-league/per-market probability calibration.

The current RPC `get_historical_model_inputs` returns the last 15 rows per requested team and a goals-only league baseline. That is insufficient for reliable league-wide count dispersion unless the caller fetches broader league history. The active RPC also needs a strict `season = '2026/27'` condition before production predictions can comply with the current-season-only rule.

## Real 2026/27 Supabase coverage audit (27 Dec 2026, refreshed)
`historical_matches` now contains 894 current-season rows with final scores:
- SP1 (LaLiga): 173
- E0 (Premier League): 167
- I1 (Serie A): 160
- D1 (Bundesliga): 126
- F1 (Ligue 1): 126
- CL (Champions League): 90
- UNL (Nations League): 52

The seven Premier League matches completed on 26 Dec 2026 were present in `partidos` but missing from `historical_matches`. They have now been added from the existing Supabase `partidos` records with their verified stored score fields and source label `supabase:partidos`. Their advanced-stat fields remain NULL because `estadisticas_partido` had no shots, shots on target, corners, cards or fouls for those matches. No zero values were fabricated and no existing rows were overwritten.

For the five domestic leagues, 744 of 752 matches have complete coverage for shots, shots on target, corners and yellow cards (the 7 new Premier League rows and 1 LaLiga row are score-only for those markets).

Team sample depth by competition: SP1 17–18 matches per team, E0 16–17, I1 16, D1/F1 14, CL 5 and UNL 1–2. Domestic leagues therefore have enough current-season score history for a 12-match window; Champions has only five games per club and Nations League is insufficient for most team-level estimates.

Statistics coverage:
- SP1: 172/173 for shots, shots on target, corners and yellow cards.
- E0: 160/167.
- I1: 160/160.
- D1: 126/126.
- F1: 126/126.
- CL: 54/90.
- UNL: 0/52.

Source mix is not homogeneous. The five domestic leagues include football-data.co.uk, football-data.org and a small number of API-Football rows. The seven newly added E0 rows are score-only records copied from `partidos`, not independently re-verified official event/stat feeds. CL includes 54 rows labelled `football-data.org + 11footy-feed (CC BY-NC 4.0)` and 36 score-only football-data.org rows. UNL rows are FixtureDownload and score-only. Do not silently describe all these rows as official match statistics.

## Observed 2026/27 outcome rates (not model accuracy)
Rates below are historical frequencies, not predictions. Each competition is calculated independently; no seasons are mixed.

| League | Matches | Avg goals | +1.5 goals | +2.5 goals | BTTS | +20.5 shots | +7.5 SOT | +8.5 corners | +3.5 cards |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| CL | 90 | 3.67 | 82.2% | 67.8% | 60.0% | 92.6%* | 88.9%* | 53.7%* | 44.4%* |
| D1 | 126 | 3.50 | 82.5% | 70.6% | 62.7% | 94.4% | 81.7% | 70.6% | 53.2% |
| E0 | 167 | 2.80 | 80.2% | 50.9% | 51.5% | 91.3%* | 65.6%* | 61.9%* | 61.3%* |
| F1 | 126 | 2.92 | 79.4% | 53.2% | 57.9% | 85.7% | 75.4% | 58.7% | 53.2% |
| I1 | 160 | 3.11 | 82.5% | 60.6% | 55.0% | 89.4% | 69.4% | 63.8% | 43.1% |
| SP1 | 173 | 3.06 | 79.2% | 57.8% | 56.1% | 87.2%* | 73.8%* | 58.7%* | 71.5%* |
| UNL | 52 | 3.00 | 80.8% | 59.6% | 55.8% | — | — | — | — |

* The E0, SP1 and CL stat-market percentages use only the matches with the relevant statistics (E0 160, SP1 172, CL 54). UNL has no advanced-stat coverage. These are descriptive rates, not calibrated forecasts; small or incomplete samples must not be presented as reliable probabilities.

## Candidate model changes
File: `cancha-model-2026-27.ts`

- Strict pre-kickoff cutoff by date.
- Strict season isolation: only 2026/27 matches are eligible for team form, league priors and count dispersion. No previous season is used as fallback, prior, blend or substitute.
- If a market/team lacks at least five valid current-season matches, the candidate returns no probability. It does not silently substitute stale prior-season form.
- Removes all season blending from the weighting functions; 2026/27 is enforced before team form, priors and dispersion.
- Home/away split retained with recency weighting (0.90 per match) and limited to the last 8 venue matches.
- Shrinkage toward the same-competition 2026/27 league averages to reduce small-sample extremes.
- Separate attack/production and opponent-conceded profiles for each statistical market.
- Adds 1X2 probabilities (home/draw/away) and +2.5 goals alongside +1.5 and BTTS.
- Adds a conservative 75% model / 25% rolling same-competition outcome-rate calibration for +1.5 and BTTS when at least 20 prior 2026/27 matches exist. +2.5 remains raw Poisson because the walk-forward check showed worse Brier after calibration.
- Negative-binomial tail probabilities for count markets when league totals are overdispersed; Poisson fallback when dispersion does not justify negative binomial.
- Missing statistics remain missing; cards require both yellow and red fields rather than treating null as zero.
- Confidence labels are stricter: high confidence requires the full 12-match team window.
- Market-specific sample counts and confidence labels.

## Walk-forward check (five domestic leagues, 2026/27 only)
A chronological SQL backtest was run over 511 historical fixtures from SP1, E0, D1, I1 and F1. For each target match it used only earlier 2026/27 results from the same competition, the previous 12 team matches, 0.90 recency decay, the venue split, same-competition weighted priors and shrinkage. Minimum sample: five prior matches per team and 20 prior league matches.

| Market | Raw model Brier | With 25% rolling league-rate blend | Decision |
|---|---:|---:|---|
| +1.5 goals | 0.1521 | 0.1519 | Keep small calibration |
| +2.5 goals | 0.2372 | 0.2379 | Do not calibrate |
| Both teams score | 0.2457 | 0.2452 | Keep small calibration |

The +2.5 calibration was removed after it worsened the score. The improvements for +1.5 and BTTS are small, so this is a positive but modest signal, not proof of a major accuracy gain. The SQL reproduces the candidate's goal-estimation logic for the walk-forward calculation; it is not an end-to-end run of the TypeScript function. The 1X2 outputs and all statistical count markets still need their own walk-forward validation and per-league breakdown.

## Blocking requirements before integration
1. The model caller must pass the complete recent history for the same competition, not just the current RPC's 15-per-team subset, because priors and count dispersion depend on the league sample.
2. Preserve `season` in historical rows and filter to exactly `2026/27` at both SQL/RPC and model layers.
3. Preserve competition isolation: each domestic league, Champions League and Nations League must have separate priors and histories.
4. Reconcile source provenance and exclude score-only or missing-stat rows from count-market fitting.
5. Run the exact TypeScript candidate in a chronological 2026/27 walk-forward backtest against version 227, with a rolling same-competition baseline and per-market calibration. No same-day/future match data.
6. Keep a market disabled when the out-of-sample sample is inadequate or Brier/Log Loss does not improve consistently.
7. Add source-aware data coverage checks so score-only rows are excluded from count-market fitting and event markets are not inferred from match totals.

## Not done
- No integration into active `index.ts`.
- No Supabase schema or Edge Function change.
- Seven score-only Premier League rows were added to `historical_matches` from existing `partidos` records; no events or advanced-stat fields were invented or overwritten.
- No Telegram message.
- No production deploy.
- No claim of improved accuracy yet: the candidate has not completed walk-forward validation.
