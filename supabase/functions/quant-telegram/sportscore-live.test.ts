import {
  buildSportScoreEventRows,
  filterSportScoreLiveFixtures,
  mapSportScoreStatus,
  mapSportScoreStats,
  buildSportScoreMatchInsight,
  sortSportScoreIncidents,
  normalizeSportScoreTeam,
  parseSportScoreMinute,
  sportScoreMatchIdFromUrl,
} from "./sportscore-live.ts";

function assertEquals(actual: unknown, expected: unknown, message = "values differ") {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(message + ": expected " + JSON.stringify(expected) + ", got " + JSON.stringify(actual));
  }
}

Deno.test("normalizes team names and strips common club suffixes", () => {
  assertEquals(normalizeSportScoreTeam("Coventry City FC"), "coventry city");
  assertEquals(normalizeSportScoreTeam("João Pedro"), "joao pedro");
  assertEquals(normalizeSportScoreTeam("Manchester United F.C."), "manchester united");
  assertEquals(normalizeSportScoreTeam("Chelsea F.C."), "chelsea");
});

Deno.test("extracts SportScore match id from match URL", () => {
  assertEquals(
    sportScoreMatchIdFromUrl("/football/match/chelsea-vs-coventry-city/318q66hxdp2dqo9/"),
    "318q66hxdp2dqo9",
  );
  assertEquals(sportScoreMatchIdFromUrl(""), null);
});

Deno.test("maps live and finished statuses without inventing unknown states", () => {
  assertEquals(mapSportScoreStatus("live"), "LIVE");
  assertEquals(mapSportScoreStatus("finished"), "FINISHED");
  assertEquals(mapSportScoreStatus("interrupted"), "PAUSED");
  assertEquals(mapSportScoreStatus("unknown"), null);
});

Deno.test("parses regular and added time while allowing missing minute", () => {
  assertEquals(parseSportScoreMinute(7), { minute: 7, extra: null });
  assertEquals(parseSportScoreMinute("90+4"), { minute: 90, extra: 4 });
  assertEquals(parseSportScoreMinute(null), { minute: null, extra: null });
});

Deno.test("maps only explicitly supplied match statistics", () => {
  assertEquals(
    mapSportScoreStats([
      { label: "Shots on Target", home: 2, away: 1 },
      { label: "Corners", home: 2, away: 0 },
      { label: "Ball Possession", home: 31, away: 69 },
    ]),
    {
      tiros_puerta_local: 2,
      tiros_puerta_visitante: 1,
      corners_local: 2,
      corners_visitante: 0,
      posesion_local: 31,
      posesion_visitante: 69,
    },
  );
});

Deno.test("stores goal and card incidents as secondary unverified events", () => {
  const rows = buildSportScoreEventRows(
    {
      id: 123,
      api_fixture_id: null,
      equipo_local: { nombre: "Coventry City FC" },
      equipo_visitante: { nombre: "Chelsea FC" },
    },
    {
      incidents: [
        { type: "Goal", side: "away", time: 7, player: "João Pedro", slug: "joao-pedro" },
        { type: "Yellow Card", side: "home", time: "44+2", player: "Player A" },
        { type: "Substitution", side: "home", time: 60, player: "Player B" },
      ],
    },
    "sportscore-123",
  );
  assertEquals(rows.length, 2);
  assertEquals(rows[0].lado_equipo, "visitante");
  assertEquals(rows[0].minuto, 7);
  assertEquals(rows[0].proveedor, "SportScore");
  assertEquals(rows[1].lado_equipo, "local");
  assertEquals(rows[1].minuto, 44);
  assertEquals(rows[1].minuto_extra, 2);
  assertEquals(rows[1].raw_payload.verification, "unverified_secondary_source");
});

Deno.test("filters live fixtures to supported CANCHA competitions", () => {
  const fixtures = [
    { status: "live", competition_slug: "english-premier-league" },
    { status: "finished", competition_slug: "english-premier-league" },
    { status: "live", competition_slug: "italian-serie-b" },
  ];
  assertEquals(filterSportScoreLiveFixtures(fixtures).length, 1);
  assertEquals(filterSportScoreLiveFixtures(fixtures)[0].competition_slug, "english-premier-league");
});

Deno.test("normalizes goal and card event types for the match timeline", () => {
  const rows = buildSportScoreEventRows(
    { id: 12, api_fixture_id: null, equipo_local: { nombre: "Coventry City" }, equipo_visitante: { nombre: "Chelsea" } },
    { incidents: [
      { type: "Goal", time: 7, side: "away", player: "João Pedro" },
      { type: "Yellow card", time: 50, side: "away", player: "Malo Gusto" },
    ] },
    "318q66hxdp2dqo9",
  );
  assertEquals(rows.map((row) => row.tipo), ["goal", "card"]);
});

Deno.test("sorts goals and cards by minute and added time", () => {
  const events = [
    { type: "Goal", time: "90+4", player: "Late scorer" },
    { type: "Yellow Card", time: 50, player: "Booked" },
    { type: "Goal", time: 7, player: "Early scorer" },
    { type: "Goal", time: "90+1", player: "First added-time scorer" },
  ];
  assertEquals(sortSportScoreIncidents(events).map((event) => event.player), [
    "Early scorer", "Booked", "First added-time scorer", "Late scorer",
  ]);
});

Deno.test("match insight only reports measurable differences", () => {
  const insight = buildSportScoreMatchInsight({
    home: "Coventry", away: "Chelsea",
    stats: [
      { label: "Ball Possession", home: 31, away: 69 },
      { label: "Shots on Target", home: 2, away: 4 },
      { label: "Corners", home: 2, away: 1 },
    ],
  });
  assertEquals(insight, [
    "Chelsea lleva el control del balón (69% de posesión).",
    "Chelsea genera más peligro: 4 tiros a puerta frente a 2.",
  ]);
  assertEquals(buildSportScoreMatchInsight({ home: "A", away: "B", stats: [] }), [
    "Sin diferencias claras en los datos disponibles para valorar el dominio o el peligro.",
  ]);
});
