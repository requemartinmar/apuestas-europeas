/**
 * CANCHA 2026/27 candidate model.
 * Pure TypeScript: no I/O, no writes, and no dependency on Deno/Supabase.
 * Uses only matches strictly earlier than the fixture date.
 * IMPORTANT: caller must pass the complete recent league history (not only the two teams' last 15 rows),
 * because league priors and count dispersion are estimated from this input.
 */

export type HistoricalMatch = {
  league_code: string;
  season?: string | null;
  match_date: string;
  home_team: string;
  away_team: string;
  home_goals: number | null;
  away_goals: number | null;
  home_shots?: number | null;
  away_shots?: number | null;
  home_shots_on_target?: number | null;
  away_shots_on_target?: number | null;
  home_corners?: number | null;
  away_corners?: number | null;
  home_yellow?: number | null;
  away_yellow?: number | null;
  home_red?: number | null;
  away_red?: number | null;
};

type Metric = "goals" | "shots" | "sot" | "corners" | "cards";
type Observation = {
  date: string;
  season: string;
  home: boolean;
  forValue: number;
  againstValue: number;
};
type Estimate = { value: number | null; n: number };

export type CanchaMarketPrediction = {
  probability: number | null;
  expected: number | null;
  homeSample: number;
  awaySample: number;
  confidence: "alta" | "media" | "baja" | "sin datos";
};

export type Cancha2026Prediction = {
  asOf: string;
  homeGoalsExpected: number | null;
  awayGoalsExpected: number | null;
  homeWin: CanchaMarketPrediction;
  draw: CanchaMarketPrediction;
  awayWin: CanchaMarketPrediction;
  over15: CanchaMarketPrediction;
  over25: CanchaMarketPrediction;
  btts: CanchaMarketPrediction;
  over205Shots: CanchaMarketPrediction;
  over75Sot: CanchaMarketPrediction;
  over85Corners: CanchaMarketPrediction;
  over35Cards: CanchaMarketPrediction;
};

const CURRENT_SEASON = "2026/27";
const RECENCY_DECAY = 0.90;
const PRIOR_STRENGTH = 5;
const MIN_VALID_GAMES = 5;
const TEAM_WINDOW = 12;
const VENUE_WINDOW = 8;

function validNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}
function mean(values: number[]): number | null {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}
function recencyWeight(index: number): number {
  return Math.pow(RECENCY_DECAY, index);
}
function weightedMean(values: Array<{ value: number; weight: number }>): number | null {
  const valid = values.filter(x => validNumber(x.value) && Number.isFinite(x.weight) && x.weight > 0);
  if (!valid.length) return null;
  const denominator = valid.reduce((sum, x) => sum + x.weight, 0);
  return denominator > 0 ? valid.reduce((sum, x) => sum + x.value * x.weight, 0) / denominator : null;
}
function shrink(value: number | null, n: number, prior: number | null): number | null {
  if (value == null) return prior;
  if (prior == null || n <= 0) return value;
  return (value * n + prior * PRIOR_STRENGTH) / (n + PRIOR_STRENGTH);
}

function valuesFor(match: HistoricalMatch, metric: Metric): { home: number | null; away: number | null } {
  if (metric === "goals") return {
    home: validNumber(match.home_goals) ? match.home_goals : null,
    away: validNumber(match.away_goals) ? match.away_goals : null,
  };
  if (metric === "shots") return {
    home: validNumber(match.home_shots) ? match.home_shots : null,
    away: validNumber(match.away_shots) ? match.away_shots : null,
  };
  if (metric === "sot") return {
    home: validNumber(match.home_shots_on_target) ? match.home_shots_on_target : null,
    away: validNumber(match.away_shots_on_target) ? match.away_shots_on_target : null,
  };
  if (metric === "corners") return {
    home: validNumber(match.home_corners) ? match.home_corners : null,
    away: validNumber(match.away_corners) ? match.away_corners : null,
  };
  // Do not turn a missing red/yellow-card field into zero.
  return {
    home: validNumber(match.home_yellow) && validNumber(match.home_red)
      ? match.home_yellow + match.home_red : null,
    away: validNumber(match.away_yellow) && validNumber(match.away_red)
      ? match.away_yellow + match.away_red : null,
  };
}

function leaguePriors(history: HistoricalMatch[], metric: Metric): { home: number | null; away: number | null } {
  const ordered = history.filter(match => match.season === CURRENT_SEASON)
    .slice().sort((a, b) => b.match_date.localeCompare(a.match_date)).slice(0, 1500);
  const h: Array<{ value: number; weight: number }> = [];
  const a: Array<{ value: number; weight: number }> = [];
  ordered.forEach((match, index) => {
    const pair = valuesFor(match, metric);
    const weight = Math.pow(0.995, index);
    if (pair.home != null) h.push({ value: pair.home, weight });
    if (pair.away != null) a.push({ value: pair.away, weight });
  });
  return { home: weightedMean(h), away: weightedMean(a) };
}

function teamObservations(
  history: HistoricalMatch[],
  team: string,
  metric: Metric,
): Observation[] {
  const rows: Observation[] = [];
  for (const match of history) {
    const pair = valuesFor(match, metric);
    if (match.home_team === team && pair.home != null && pair.away != null) {
      rows.push({ date: match.match_date, season: match.season ?? "", home: true, forValue: pair.home, againstValue: pair.away });
    } else if (match.away_team === team && pair.home != null && pair.away != null) {
      rows.push({ date: match.match_date, season: match.season ?? "", home: false, forValue: pair.away, againstValue: pair.home });
    }
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date)).slice(0, TEAM_WINDOW);
}

function estimateSide(
  observations: Observation[],
  side: "for" | "against",
  venue: "home" | "away",
  prior: number | null,
): Estimate {
  const key = side === "for" ? "forValue" : "againstValue";
  const all = observations.map((row, index) => ({
    value: row[key],
    weight: recencyWeight(index),
  }));
  const venueRows = observations.filter(row => row.home === (venue === "home")).slice(0, VENUE_WINDOW);
  const venueValues = venueRows.map((row, index) => ({
    value: row[key],
    weight: recencyWeight(index),
  }));
  const allMean = weightedMean(all);
  const venueMean = weightedMean(venueValues);
  const blended = venueRows.length >= 3 && venueMean != null && allMean != null
    ? 0.70 * venueMean + 0.30 * allMean
    : allMean;
  const validN = observations.length;
  return { value: shrink(blended, validN, prior), n: validN };
}

function poissonOver(lambda: number, line: number): number {
  if (!Number.isFinite(lambda) || lambda <= 0) return 0;
  const limit = Math.floor(line);
  let term = Math.exp(-lambda);
  let cumulative = term;
  for (let k = 1; k <= limit; k++) {
    term *= lambda / k;
    cumulative += term;
  }
  return Math.max(0, Math.min(1, 1 - cumulative));
}

// Lanczos approximation, used for non-integer negative-binomial shape parameters.
function logGamma(z: number): number {
  const coefficients = [
    676.5203681218851, -1259.1392167224028, 771.3234287776531,
    -176.6150291621406, 12.507343278686905, -0.13857109526572012,
    9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (z < 0.5) return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * z)) - logGamma(1 - z);
  let x = 0.99999999999980993;
  const shifted = z - 1;
  for (let i = 0; i < coefficients.length; i++) x += coefficients[i] / (shifted + i + 1);
  const t = shifted + coefficients.length - 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (shifted + 0.5) * Math.log(t) - t + Math.log(x);
}

function negativeBinomialOver(lambda: number, line: number, alpha: number): number {
  if (!Number.isFinite(lambda) || lambda <= 0) return 0;
  if (!Number.isFinite(alpha) || alpha <= 0.015) return poissonOver(lambda, line);
  const shape = 1 / Math.min(alpha, 3);
  const p = shape / (shape + lambda);
  const q = 1 - p;
  let pmf = Math.exp(shape * Math.log(p));
  let cumulative = pmf;
  for (let k = 1; k <= Math.floor(line); k++) {
    pmf *= ((k - 1 + shape) / k) * q;
    cumulative += pmf;
  }
  return Math.max(0, Math.min(1, 1 - cumulative));
}

function leagueDispersion(history: HistoricalMatch[], metric: Metric): number {
  const ordered = history.filter(match => match.season === CURRENT_SEASON)
    .slice().sort((a, b) => b.match_date.localeCompare(a.match_date)).slice(0, 1500);
  const totals: Array<{ value: number; weight: number }> = [];
  ordered.forEach((match, index) => {
    const pair = valuesFor(match, metric);
    if (pair.home == null || pair.away == null) return;
    totals.push({
      value: pair.home + pair.away,
      weight: Math.pow(0.995, index),
    });
  });
  if (totals.length < 30) return 0;
  const weightSum = totals.reduce((sum, row) => sum + row.weight, 0);
  if (weightSum <= 0) return 0;
  const avg = totals.reduce((sum, row) => sum + row.value * row.weight, 0) / weightSum;
  const v = totals.reduce((sum, row) => sum + row.weight * (row.value - avg) ** 2, 0) / weightSum;
  if (avg <= 0) return 0;
  return Math.max(0, Math.min(3, (v - avg) / (avg * avg)));
}

type LeagueGoalRates = { matches: number; over15: number | null; over25: number | null; btts: number | null };

function leagueGoalRates(history: HistoricalMatch[]): LeagueGoalRates {
  const valid = history.filter(match =>
    match.season === CURRENT_SEASON &&
    validNumber(match.home_goals) && validNumber(match.away_goals)
  );
  if (!valid.length) return { matches: 0, over15: null, over25: null, btts: null };
  return {
    matches: valid.length,
    over15: valid.filter(match => Number(match.home_goals) + Number(match.away_goals) >= 2).length / valid.length,
    over25: valid.filter(match => Number(match.home_goals) + Number(match.away_goals) >= 3).length / valid.length,
    btts: valid.filter(match => Number(match.home_goals) > 0 && Number(match.away_goals) > 0).length / valid.length,
  };
}

// A small 25% same-competition calibration blend reduces overconfident tails.
// The empirical rate is calculated only from earlier matches in the same 2026/27 competition.
function calibrateGoalProbability(modelProbability: number, empiricalRate: number | null, sample: number): number {
  if (empiricalRate == null || sample < 20) return modelProbability;
  return Math.max(0, Math.min(1, 0.75 * modelProbability + 0.25 * empiricalRate));
}

function scoreOutcomeProbabilities(homeLambda: number, awayLambda: number): { home: number; draw: number; away: number } {
  const pmf = (lambda: number) => {
    const values = [Math.exp(-lambda)];
    for (let goals = 1; goals <= 10; goals++) values.push(values[goals - 1] * lambda / goals);
    return values;
  };
  const home = pmf(homeLambda);
  const away = pmf(awayLambda);
  let homeWin = 0, draw = 0, awayWin = 0, total = 0;
  for (let h = 0; h <= 10; h++) {
    for (let a = 0; a <= 10; a++) {
      const p = home[h] * away[a];
      total += p;
      if (h > a) homeWin += p;
      else if (h === a) draw += p;
      else awayWin += p;
    }
  }
  if (total <= 0) return { home: 0, draw: 0, away: 0 };
  return { home: homeWin / total, draw: draw / total, away: awayWin / total };
}

function confidence(n: number): CanchaMarketPrediction["confidence"] {
  if (n < MIN_VALID_GAMES) return "sin datos";
  if (n >= 12) return "alta";
  if (n >= 8) return "media";
  return "baja";
}
function emptyMarket(homeN = 0, awayN = 0): CanchaMarketPrediction {
  return { probability: null, expected: null, homeSample: homeN, awaySample: awayN, confidence: "sin datos" };
}
function buildCountMarket(
  history: HistoricalMatch[],
  metric: Exclude<Metric, "goals">,
  homeEstimate: Estimate,
  awayEstimate: Estimate,
  line: number,
): CanchaMarketPrediction {
  if (homeEstimate.value == null || awayEstimate.value == null ||
      homeEstimate.n < MIN_VALID_GAMES || awayEstimate.n < MIN_VALID_GAMES) {
    return emptyMarket(homeEstimate.n, awayEstimate.n);
  }
  const expected = homeEstimate.value + awayEstimate.value;
  return {
    probability: negativeBinomialOver(expected, line, leagueDispersion(history, metric)),
    expected,
    homeSample: homeEstimate.n,
    awaySample: awayEstimate.n,
    confidence: confidence(Math.min(homeEstimate.n, awayEstimate.n)),
  };
}

export function predictCancha2026(
  allHistory: HistoricalMatch[],
  leagueCode: string,
  homeTeam: string,
  awayTeam: string,
  kickoffDate: string,
): Cancha2026Prediction {
  // Rule: this season is the only source for team form and league priors.
  // Older seasons are deliberately excluded; if current-season coverage is insufficient,
  // the caller gets no probability rather than a stale-form estimate.
  const history = allHistory
    .filter(row => row.league_code === leagueCode && row.season === CURRENT_SEASON &&
      row.match_date < kickoffDate && row.home_team && row.away_team &&
      row.home_team !== row.away_team)
    .sort((a, b) => a.match_date.localeCompare(b.match_date));
  const homeRecentGoals = teamObservations(history, homeTeam, "goals");
  const awayRecentGoals = teamObservations(history, awayTeam, "goals");
  const goalPrior = leaguePriors(history, "goals");
  const hgFor = estimateSide(homeRecentGoals, "for", "home", goalPrior.home);
  const hgAgainst = estimateSide(homeRecentGoals, "against", "home", goalPrior.away);
  const agFor = estimateSide(awayRecentGoals, "for", "away", goalPrior.away);
  const agAgainst = estimateSide(awayRecentGoals, "against", "away", goalPrior.home);
  const homeGoalsExpected = hgFor.value != null && agAgainst.value != null
    ? 0.5 * (hgFor.value + agAgainst.value) : null;
  const awayGoalsExpected = agFor.value != null && hgAgainst.value != null
    ? 0.5 * (agFor.value + hgAgainst.value) : null;
  const goalsNHome = Math.min(hgFor.n, hgAgainst.n);
  const goalsNAway = Math.min(agFor.n, agAgainst.n);

  let homeWin = emptyMarket(goalsNHome, goalsNAway);
  let draw = emptyMarket(goalsNHome, goalsNAway);
  let awayWin = emptyMarket(goalsNHome, goalsNAway);
  let over15 = emptyMarket(goalsNHome, goalsNAway);
  let over25 = emptyMarket(goalsNHome, goalsNAway);
  let btts = emptyMarket(goalsNHome, goalsNAway);
  if (homeGoalsExpected != null && awayGoalsExpected != null &&
      goalsNHome >= MIN_VALID_GAMES && goalsNAway >= MIN_VALID_GAMES) {
    const total = homeGoalsExpected + awayGoalsExpected;
    const level = confidence(Math.min(goalsNHome, goalsNAway));
    const rates = leagueGoalRates(history);
    const outcomes = scoreOutcomeProbabilities(homeGoalsExpected, awayGoalsExpected);
    homeWin = { probability: outcomes.home, expected: null, homeSample: goalsNHome, awaySample: goalsNAway, confidence: level };
    draw = { probability: outcomes.draw, expected: null, homeSample: goalsNHome, awaySample: goalsNAway, confidence: level };
    awayWin = { probability: outcomes.away, expected: null, homeSample: goalsNHome, awaySample: goalsNAway, confidence: level };
    over15 = {
      probability: calibrateGoalProbability(poissonOver(total, 1.5), rates.over15, rates.matches),
      expected: total,
      homeSample: goalsNHome,
      awaySample: goalsNAway,
      confidence: level,
    };
    over25 = {
      // Walk-forward checks did not support calibration for +2.5; retain raw Poisson probability.
      probability: poissonOver(total, 2.5),
      expected: total,
      homeSample: goalsNHome,
      awaySample: goalsNAway,
      confidence: level,
    };
    btts = {
      probability: calibrateGoalProbability(
        (1 - Math.exp(-homeGoalsExpected)) * (1 - Math.exp(-awayGoalsExpected)),
        rates.btts,
        rates.matches,
      ),
      expected: null,
      homeSample: goalsNHome,
      awaySample: goalsNAway,
      confidence: level,
    };
  }

  const getEstimates = (metric: Exclude<Metric, "goals">) => {
    const prior = leaguePriors(history, metric);
    const homeObs = teamObservations(history, homeTeam, metric);
    const awayObs = teamObservations(history, awayTeam, metric);
    const homeFor = estimateSide(homeObs, "for", "home", prior.home);
    const awayAgainst = estimateSide(awayObs, "against", "away", prior.home);
    const awayFor = estimateSide(awayObs, "for", "away", prior.away);
    const homeAgainst = estimateSide(homeObs, "against", "home", prior.away);
    return {
      home: {
        value: homeFor.value != null && awayAgainst.value != null
          ? 0.5 * (homeFor.value + awayAgainst.value) : null,
        n: Math.min(homeFor.n, awayAgainst.n),
      },
      away: {
        value: awayFor.value != null && homeAgainst.value != null
          ? 0.5 * (awayFor.value + homeAgainst.value) : null,
        n: Math.min(awayFor.n, homeAgainst.n),
      },
    };
  };

  const shots = getEstimates("shots");
  const sot = getEstimates("sot");
  const corners = getEstimates("corners");
  const cards = getEstimates("cards");

  return {
    asOf: kickoffDate,
    homeGoalsExpected,
    awayGoalsExpected,
    homeWin,
    draw,
    awayWin,
    over15,
    over25,
    btts,
    over205Shots: buildCountMarket(history, "shots", shots.home, shots.away, 20.5),
    over75Sot: buildCountMarket(history, "sot", sot.home, sot.away, 7.5),
    over85Corners: buildCountMarket(history, "corners", corners.home, corners.away, 8.5),
    over35Cards: buildCountMarket(history, "cards", cards.home, cards.away, 3.5),
  };
}
