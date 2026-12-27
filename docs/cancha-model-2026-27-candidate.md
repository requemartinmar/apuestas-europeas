# CANCHA — candidate model 2026/27

## Status
This branch contains an isolated pure-TypeScript candidate model and unit tests. It is not imported by the active Edge Function, not deployed, and does not change Supabase data or production.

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

The current RPC `get_historical_model_inputs` returns the last 15 rows per requested team and a goals-only league baseline. That is insufficient for reliable league-wide count dispersion unless the caller fetches broader league history.

## Real 2026/27 Supabase coverage audit (27 Dec 2026)
Season rows in `historical_matches`:
- SP1: 173
- E0: 160
- I1: 160
- D1: 126
- F1: 126
- CL: 90
- UNL: 52

For SP1/E0/I1/D1/F1, 744 of 745 matches have complete coverage for shots, shots on target, corners and yellow cards.

Team sample depth by competition: SP1 17–18 matches per team, E0/I1 16, D1/F1 14, CL 5 and UNL 1–2. The five domestic leagues therefore have enough current-season team history for a 12-match window; Champions has only five games per club and Nations League is insufficient.

Statistics coverage:
- SP1: 172/173 for shots, shots on target, corners and yellow cards.
- E0: 160/160.
- I1: 160/160.
- D1: 126/126.
- F1: 126/126.
- CL: 54/90.
- UNL: 0/52.

Source mix is not homogeneous. The five domestic leagues include football-data.co.uk, football-data.org and a small number of API-Football rows. CL includes 54 rows labelled `football-data.org + 11footy-feed (CC BY-NC 4.0)` and 36 score-only football-data.org rows. UNL rows are FixtureDownload and score-only. Do not silently describe all these rows as official match statistics.

## Observed 2026/27 outcome rates (not model accuracy)
Rates below are historical frequencies, not predictions:
| League | +1.5 goals | BTTS | +20.5 shots | +7.5 SOT | +8.5 corners | +3.5 cards |
|---|---:|---:|---:|---:|---:|---:|
| CL | 82.2% | 60.0% | 92.6%* | 88.9%* | 53.7%* | 44.4%* |
| D1 | 82.5% | 62.7% | 94.4% | 81.7% | 70.6% | 53.2% |
| E0 | 80.6% | 52.5% | 91.3% | 65.6% | 61.9% | 61.3% |
| F1 | 79.4% | 57.9% | 85.7% | 75.4% | 58.7% | 53.2% |
| I1 | 82.5% | 55.0% | 89.4% | 69.4% | 63.8% | 43.1% |
| SP1 | 79.2% | 56.1% | 87.2% | 73.8% | 58.7% | 71.5% |

* CL frequencies use only the 54 matches with the relevant statistics; they are too small to treat as stable calibration.

## Candidate model changes
File: `cancha-model-2026-27.ts`

- Strict pre-kickoff cutoff by date.
- Strict season isolation: only 2026/27 matches are eligible for team form, league priors and count dispersion. Previous seasons cannot alter a prediction when current-season sample exists.
- If a market/team lacks at least five valid current-season matches, the candidate returns no probability instead of silently substituting stale prior-season form. Earlier seasons remain available for offline research and may be used only in a separately tested fallback policy, never blended by default.
- Home/away split retained but based on weighted observations and limited to the last 8 venue matches.
- Shrinkage toward league averages to reduce small-sample extremes.
- Separate attack/production and opponent-conceded profiles for each statistical market.
- Negative-binomial tail probabilities for count markets when league totals are overdispersed; Poisson fallback when dispersion does not justify negative binomial.
- Missing statistics remain missing; cards require both yellow and red fields rather than treating null as zero.
- Market-specific sample counts and confidence labels.

## Blocking requirements before integration
1. The model caller must pass the complete recent league history, not just the current RPC's 15-per-team subset, because priors and count dispersion depend on the league sample.
2. Preserve `season` in the historical rows passed to the model and verify that current-season labels are normalized to `2026/27`.
3. Reconcile source provenance and exclude score-only or missing-stat rows from count-market fitting.
4. Run a chronological 2026/27 walk-forward backtest against version 227, with a rolling league baseline and per-market calibration. No same-day/future match data.
5. Keep a market disabled when the out-of-sample sample is inadequate or Brier/Log Loss does not improve consistently.

## Not done
- No integration into `index.ts`.
- No Supabase schema/function change.
- No data insert/update/delete.
- No Telegram message.
- No production deploy.
- No claim of improved accuracy yet: the candidate has not completed walk-forward validation.
