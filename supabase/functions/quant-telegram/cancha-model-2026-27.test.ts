import { predictCancha2026, type HistoricalMatch } from "./cancha-model-2026-27.ts";

function sampleHistory(): HistoricalMatch[] {
  const rows: HistoricalMatch[] = [];
  for (let i = 0; i < 12; i++) {
    const day = String(i + 1).padStart(2, "0");
    rows.push({
      league_code: "SP1", season: "2026/27", match_date: `2026-09-${day}`,
      home_team: "Home FC", away_team: `Rival ${i}`,
      home_goals: 2, away_goals: 1,
      home_shots: 15 + (i % 3), away_shots: 9 + (i % 2),
      home_shots_on_target: 6, away_shots_on_target: 3,
      home_corners: 6, away_corners: 4,
      home_yellow: 2, away_yellow: 2, home_red: 0, away_red: 0,
    });
    rows.push({
      league_code: "SP1", season: "2026/27", match_date: `2026-09-${day}`,
      home_team: `Opponent ${i}`, away_team: "Away FC",
      home_goals: 1, away_goals: 2,
      home_shots: 8, away_shots: 14 + (i % 2),
      home_shots_on_target: 2, away_shots_on_target: 5,
      home_corners: 3, away_corners: 6,
      home_yellow: 1, away_yellow: 3, home_red: 0, away_red: 0,
    });
  }
  return rows;
}

Deno.test("returns finite probabilities and uses only prior matches", () => {
  const prediction = predictCancha2026(sampleHistory(), "SP1", "Home FC", "Away FC", "2026-10-01");
  for (const market of [
    prediction.homeWin, prediction.draw, prediction.awayWin,
    prediction.over15, prediction.over25, prediction.btts,
    prediction.over205Shots, prediction.over75Sot, prediction.over85Corners, prediction.over35Cards,
  ]) {
    if (market.probability == null) throw new Error("Expected a probability for a sufficiently covered market");
    if (!Number.isFinite(market.probability) || market.probability < 0 || market.probability > 1) {
      throw new Error("Probability outside [0,1]");
    }
  }
  if (prediction.over15.homeSample !== 12 || prediction.over15.awaySample !== 12) {
    throw new Error("Expected 12 prior matches per team");
  }
  const outcomeTotal = Number(prediction.homeWin.probability) +
    Number(prediction.draw.probability) + Number(prediction.awayWin.probability);
  if (Math.abs(outcomeTotal - 1) > 1e-9) {
    throw new Error("1X2 probabilities must sum to 1");
  }
});

Deno.test("does not use future matches", () => {
  const prediction = predictCancha2026(sampleHistory(), "SP1", "Home FC", "Away FC", "2026-09-01");
  if (prediction.over15.probability !== null) throw new Error("Future information leaked into prediction");
  if (prediction.over205Shots.probability !== null) throw new Error("Future statistics leaked into prediction");
});

Deno.test("missing statistics remain unavailable instead of becoming zero", () => {
  const rows = sampleHistory().map(row => ({
    ...row,
    home_shots: null, away_shots: null,
    home_shots_on_target: null, away_shots_on_target: null,
    home_corners: null, away_corners: null,
    home_yellow: null, away_yellow: null,
    home_red: null, away_red: null,
  }));
  const prediction = predictCancha2026(rows, "SP1", "Home FC", "Away FC", "2026-10-01");
  if (prediction.over15.probability == null) throw new Error("Goals should remain available");
  for (const market of [prediction.over205Shots, prediction.over75Sot, prediction.over85Corners, prediction.over35Cards]) {
    if (market.probability !== null) throw new Error("Missing statistics were treated as zero");
  }
});


Deno.test("older seasons never override current-season form", () => {
  const current = sampleHistory();
  const oldSeason = current.map(row => ({
    ...row,
    season: "2025/26",
    home_goals: 0,
    away_goals: 5,
    home_shots: 1,
    away_shots: 40,
    home_shots_on_target: 0,
    away_shots_on_target: 20,
    home_corners: 0,
    away_corners: 20,
    home_yellow: 0,
    away_yellow: 10,
  }));
  const baseline = predictCancha2026(current, "SP1", "Home FC", "Away FC", "2026-10-01");
  const withOlderSeason = predictCancha2026([...current, ...oldSeason], "SP1", "Home FC", "Away FC", "2026-10-01");
  const markets = ["over15", "btts", "over205Shots", "over75Sot", "over85Corners", "over35Cards"] as const;
  for (const key of markets) {
    if (baseline[key].probability !== withOlderSeason[key].probability) {
      throw new Error(`Older season changed current-season prediction for ${key}`);
    }
  }
});

Deno.test("does not fall back to previous season when current-season sample is insufficient", () => {
  const current = sampleHistory().slice(0, 4);
  const old = sampleHistory().map(row => ({ ...row, season: "2025/26" }));
  const prediction = predictCancha2026([...current, ...old], "SP1", "Home FC", "Away FC", "2026-10-01");
  if (prediction.over15.probability !== null) throw new Error("Old season should not create a current-season goal probability");
  if (prediction.over205Shots.probability !== null) throw new Error("Old season should not create a current-season stats probability");
});


Deno.test("calibrates goal markets toward the same-competition current-season rate", () => {
  const rows = sampleHistory();
  const prediction = predictCancha2026(rows, "SP1", "Home FC", "Away FC", "2026-10-01");
  const total = Number(prediction.homeGoalsExpected) + Number(prediction.awayGoalsExpected);
  const rawOver15 = 1 - Math.exp(-total) * (1 + total);
  const empiricalOver15 = rows.filter(row =>
    Number(row.home_goals) + Number(row.away_goals) >= 2
  ).length / rows.length;
  const expected = 0.75 * rawOver15 + 0.25 * empiricalOver15;
  if (Math.abs(Number(prediction.over15.probability) - expected) > 1e-9) {
    throw new Error("Expected 25% calibration toward the current competition's empirical rate");
  }
});


Deno.test("does not apply calibration to over 2.5 when walk-forward score worsens", () => {
  const prediction = predictCancha2026(sampleHistory(), "SP1", "Home FC", "Away FC", "2026-10-01");
  const total = Number(prediction.homeGoalsExpected) + Number(prediction.awayGoalsExpected);
  const rawOver25 = 1 - Math.exp(-total) * (1 + total + (total * total) / 2);
  if (Math.abs(Number(prediction.over25.probability) - rawOver25) > 1e-9) {
    throw new Error("Over 2.5 must keep its uncalibrated Poisson probability");
  }
});
