const API_BASE = "https://sportscore.com";
const PROVIDER = "SportScore";
const COMPETITION_SLUGS: Record<string, string> = {
  "39": "english-premier-league",
  "140": "spanish-la-liga",
  "135": "italian-serie-a",
  "78": "bundesliga",
  "61": "french-ligue-1",
  "2": "uefa-champions-league",
};

type CacheEntry = { at: number; value: any };
const fixtureCache = new Map<string, CacheEntry>();
const detailCache = new Map<string, CacheEntry>();

function cacheGet(cache: Map<string, CacheEntry>, key: string, ttlMs: number) {
  const item = cache.get(key);
  if (!item || Date.now() - item.at > ttlMs) return null;
  return item.value;
}

function cacheSet(cache: Map<string, CacheEntry>, key: string, value: any) {
  cache.set(key, { at: Date.now(), value });
}

export function normalizeSportScoreTeam(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\bfootball club\b|\bf\s*\.?\s*c\.?|\bc\s*\.?\s*f\.?|\bafc\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function sportScoreMatchIdFromUrl(value: unknown): string | null {
  const url = String(value ?? "");
  const match = url.match(/\/([a-z0-9]{10,24})\/?$/i);
  return match?.[1] ?? null;
}

export function mapSportScoreStatus(value: unknown): string | null {
  switch (String(value ?? "").toLowerCase()) {
    case "live": return "LIVE";
    case "interrupted": return "PAUSED";
    case "finished": return "FINISHED";
    case "postponed": return "POSTPONED";
    case "upcoming": return "SCHEDULED";
    default: return null;
  }
}

export function parseSportScoreMinute(value: unknown): { minute: number | null; extra: number | null } {
  if (value == null || value === "") return { minute: null, extra: null };
  const raw = String(value).trim();
  const match = raw.match(/^(\d+)(?:\s*\+\s*(\d+))?$/);
  if (!match) return { minute: null, extra: null };
  return {
    minute: Number(match[1]),
    extra: match[2] == null ? null : Number(match[2]),
  };
}

function relationName(value: any): string {
  if (Array.isArray(value)) return String(value[0]?.nombre ?? "");
  return String(value?.nombre ?? "");
}

function parseScore(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

function madridDate(value: string | Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Madrid",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(value));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return get("year") + "-" + get("month") + "-" + get("day");
}

async function fetchSportScoreViaDatabase(supabase: any, kind: "fixtures" | "match", value: string, status = "live"): Promise<any> {
  const budget = await supabase.rpc("cancha_live_reserve_api_request", { p_daily_limit: 5000 });
  if (budget.error) throw new Error("SportScore daily budget RPC: " + budget.error.message);
  const allowed = Array.isArray(budget.data) ? budget.data[0] : budget.data;
  if (allowed !== true) throw new Error("Presupuesto diario de SportScore agotado; se detienen las consultas externas hasta el siguiente día UTC");
  const request = await supabase.rpc(
    kind === "fixtures" ? "cancha_live_request_fixtures_status" : "cancha_live_request_match",
    kind === "fixtures" ? { p_date: value, p_status: status } : { p_match_id: value },
  );
  if (request.error) throw new Error("SportScore request RPC: " + request.error.message);
  const rawRequestId = Array.isArray(request.data) ? request.data[0] : request.data;
  const requestId = Number(rawRequestId);
  if (!Number.isFinite(requestId)) throw new Error("SportScore request id inválido");

  for (let attempt = 0; attempt < 80; attempt++) {
    const read = await supabase.rpc("cancha_live_read_response", { p_request_id: requestId });
    if (read.error) throw new Error("SportScore response RPC: " + read.error.message);
    const rawResult = Array.isArray(read.data) ? read.data[0] : read.data;
    const result = typeof rawResult === "string" ? JSON.parse(rawResult) : rawResult;
    if (result?.ready === true) {
      if (Number(result.status_code) < 200 || Number(result.status_code) >= 300) {
        throw new Error("SportScore HTTP " + result.status_code);
      }
      return result.body;
    }
    await new Promise((resolve) => setTimeout(resolve, 700));
  }
  console.warn("sportscore_response_poll_timeout", { request_id: requestId, kind, value, status });
  throw new Error("Timeout esperando respuesta SportScore");
}
function mergeRawPayload(current: any, patch: Record<string, unknown>) {
  const base = current && typeof current === "object" && !Array.isArray(current) ? current : {};
  return { ...base, ...patch };
}

export function mapSportScoreStats(stats: any[]): Record<string, number> {
  const result: Record<string, number> = {};
  const pairs: Record<string, [string, string]> = {
    "ball possession": ["posesion_local", "posesion_visitante"],
    "shots on target": ["tiros_puerta_local", "tiros_puerta_visitante"],
    "shots off target": ["tiros_fuera_local", "tiros_fuera_visitante"],
    "shots": ["tiros_totales_local", "tiros_totales_visitante"],
    "total shots": ["tiros_totales_local", "tiros_totales_visitante"],
    "corners": ["corners_local", "corners_visitante"],
    "fouls": ["faltas_local", "faltas_visitante"],
    "yellow cards": ["tarjetas_amarillas_local", "tarjetas_amarillas_visitante"],
    "red cards": ["tarjetas_rojas_local", "tarjetas_rojas_visitante"],
  };
  for (const item of stats ?? []) {
    const label = String(item?.label ?? "").toLowerCase().replace(/\s+/g, " ").trim();
    const keys = pairs[label];
    if (!keys) continue;
    const home = Number(item?.home);
    const away = Number(item?.away);
    if (item?.home != null && Number.isFinite(home) && home >= 0) result[keys[0]] = home;
    if (item?.away != null && Number.isFinite(away) && away >= 0) result[keys[1]] = away;
  }
  return result;
}

export function sortSportScoreIncidents(incidents: any[]): any[] {
  return (incidents ?? []).map((event, index) => {
    const parsed = parseSportScoreMinute(event?.time);
    return { event, index, minute: parsed.minute, extra: parsed.extra ?? 0 };
  }).sort((a, b) => {
    if (a.minute == null && b.minute == null) return a.index - b.index;
    if (a.minute == null) return 1;
    if (b.minute == null) return -1;
    return a.minute - b.minute || a.extra - b.extra || a.index - b.index;
  }).map((item) => item.event);
}

export function buildSportScoreMatchInsight(match: any): string[] {
  const stats = Array.isArray(match?.stats) ? match.stats : [];
  const findPair = (labels: string[]) => {
    const item = stats.find((value: any) =>
      labels.includes(String(value?.label ?? "").toLowerCase().replace(/\s+/g, " ").trim())
    );
    if (!item || item.home == null || item.away == null) return null;
    const home = Number(item.home), away = Number(item.away);
    return Number.isFinite(home) && Number.isFinite(away) ? [home, away] as [number, number] : null;
  };
  const lines: string[] = [];
  const possession = findPair(["ball possession"]);
  if (possession && Math.abs(possession[0] - possession[1]) >= 8) {
    const side = possession[0] > possession[1] ? match.home : match.away;
    lines.push(String(side) + " lleva el control del balón (" + Math.max(...possession) + "% de posesión).");
  }
  const onTarget = findPair(["shots on target"]);
  if (onTarget && Math.abs(onTarget[0] - onTarget[1]) >= 2) {
    const side = onTarget[0] > onTarget[1] ? match.home : match.away;
    lines.push(String(side) + " genera más peligro: " + Math.max(...onTarget) + " tiros a puerta frente a " + Math.min(...onTarget) + ".");
  }
  const totalShots = findPair(["shots", "total shots"]);
  if (totalShots && Math.abs(totalShots[0] - totalShots[1]) >= 3) {
    const side = totalShots[0] > totalShots[1] ? match.home : match.away;
    lines.push(String(side) + " acumula más remates (" + Math.max(...totalShots) + " frente a " + Math.min(...totalShots) + ").");
  }
  const corners = findPair(["corners"]);
  if (corners && Math.abs(corners[0] - corners[1]) >= 2) {
    const side = corners[0] > corners[1] ? match.home : match.away;
    lines.push(String(side) + " ha forzado más córneres (" + Math.max(...corners) + " frente a " + Math.min(...corners) + ").");
  }
  return lines.length ? lines.slice(0, 3) : ["Sin diferencias claras en los datos disponibles para valorar el dominio o el peligro."];
}

export function buildSportScoreEventRows(matchRow: any, detail: any, sportScoreMatchId: string): any[] {
  const incidents = Array.isArray(detail?.incidents) ? detail.incidents : [];
  const homeName = relationName(matchRow.equipo_local);
  const awayName = relationName(matchRow.equipo_visitante);
  const fixtureId = Number(matchRow.api_fixture_id ?? -Number(matchRow.id));
  const rows: any[] = [];
  for (const incident of incidents) {
    const type = String(incident?.type ?? "").trim();
    const lowerType = type.toLowerCase();
    const isGoal = lowerType.includes("goal");
    const isCard = lowerType.includes("card");
    if (!isGoal && !isCard) continue;
    const player = String(incident?.player ?? "").trim();
    if (!player) continue;
    const side = String(incident?.side ?? "").toLowerCase();
    if (side !== "home" && side !== "away") continue;
    const parsed = parseSportScoreMinute(incident?.time);
    const team = side === "home" ? homeName : awayName;
    const stablePlayer = String(incident?.slug ?? normalizeSportScoreTeam(player)).toLowerCase();
    const eventKey = "ss:" + lowerType.replace(/[^a-z0-9]+/g, "_") + ":" +
      (parsed.minute == null ? "na" : String(parsed.minute)) + ":" +
      (parsed.extra == null ? "0" : String(parsed.extra)) + ":" + side + ":" + stablePlayer;
    rows.push({
      partido_id: Number(matchRow.id),
      proveedor: PROVIDER,
      fixture_id: Number.isFinite(fixtureId) ? fixtureId : -Number(matchRow.id),
      event_key: eventKey,
      minuto: parsed.minute,
      minuto_extra: parsed.extra,
      equipo: team,
      lado_equipo: side === "home" ? "local" : "visitante",
      jugador: player,
      asistente: incident?.assist ?? incident?.assister ?? incident?.assist_player ?? null,
      tipo: isGoal ? "goal" : "card",
      detalle: [type, incident?.detail, incident?.reason].filter(Boolean).join(" · "),
      raw_payload: {
        source: PROVIDER,
        sportscore_match_id: sportScoreMatchId,
        incident,
        verification: "unverified_secondary_source",
      },
    });
  }
  return rows;
}

async function syncDetail(supabase: any, row: any, fixture: any): Promise<{ ok: boolean; finished: boolean }> {
  const sportScoreId = sportScoreMatchIdFromUrl(fixture?.url);
  if (!sportScoreId) return { ok: false, finished: false };
  const stored = row.raw_payload?.sportscore ?? {};
  const fetchedAt = stored.detail_fetched_at ? Date.parse(stored.detail_fetched_at) : 0;
  const status = String(fixture?.status ?? "").toLowerCase();
  if (status === "finished" && stored.detail_status === "finished" && stored.archive_status === "archived_secondary_pending_official_verification" && fetchedAt > 0) return { ok: true, finished: true };

  let payload: any;
  const lastAttemptAt = Date.parse(stored.detail_attempted_at ?? stored.detail_fetched_at ?? "") || 0;
  if (status === "finished" && lastAttemptAt && Date.now() - lastAttemptAt < 15 * 60 * 1000) {
    return { ok: false, finished: true };
  }
  try {
    payload = await fetchSportScoreViaDatabase(supabase, "match", sportScoreId);
  } catch (error) {
    const attemptedAt = new Date().toISOString();
    await supabase.from("partidos").update({
      raw_payload: mergeRawPayload(row.raw_payload, { sportscore: { ...(stored ?? {}), detail_attempted_at: attemptedAt } }),
    }).eq("id", row.id);
    console.warn("sportscore_detail_fetch_failed", { match_id: row.id, error: String(error) });
    return { ok: false, finished: false };
  }
  const detail = payload?.match;
  if (!detail || typeof detail !== "object") {
    const attemptedAt = new Date().toISOString();
    await supabase.from("partidos").update({
      raw_payload: mergeRawPayload(row.raw_payload, { sportscore: { ...(stored ?? {}), detail_attempted_at: attemptedAt } }),
    }).eq("id", row.id);
    return { ok: false, finished: false };
  }

  let persistenceOk = true;
  const eventRows = buildSportScoreEventRows(row, detail, sportScoreId);
  if (eventRows.length) {
    const { error } = await supabase.from("partido_eventos").upsert(eventRows, {
      onConflict: "partido_id,proveedor,event_key", ignoreDuplicates: false,
    });
    if (error) {
      persistenceOk = false;
      console.warn("sportscore_events_upsert_failed", { match_id: row.id, error: error.message });
    }
  }

  const statValues = mapSportScoreStats(Array.isArray(detail.stats) ? detail.stats : []);
  if (Object.keys(statValues).length) {
    const { data: existing, error: readError } = await supabase.from("estadisticas_partido")
      .select("*").eq("partido_id", row.id).maybeSingle();
    if (readError) {
      persistenceOk = false;
      console.warn("sportscore_stats_read_failed", { match_id: row.id, error: readError.message });
    } else {
      const now = new Date().toISOString();
      const existingSources = String(existing?.fuente ?? "").toLowerCase().split("+").map((source) => source.trim()).filter(Boolean);
      const existingIsOnlySportScore = existingSources.length > 0 && existingSources.every((source) => source.includes("sportscore"));
      const raw = mergeRawPayload(existing?.raw_payload, {
        sportscore: { ...(existing?.raw_payload?.sportscore ?? {}), match_id: sportScoreId,
          stats: detail.stats, captured_at: now, verification: "unverified_secondary_source" },
      });
      if (!existing) {
        const { error } = await supabase.from("estadisticas_partido").insert({
          partido_id: Number(row.id), ...statValues,
          fuente: "SportScore (secundaria, sin verificar)", capturado_at: now, raw_payload: raw,
        });
        if (error) {
          persistenceOk = false;
          console.warn("sportscore_stats_insert_failed", { match_id: row.id, error: error.message });
        }
      } else {
        const patch: Record<string, unknown> = { capturado_at: now, raw_payload: raw };
        let changed = false;
        for (const [key, value] of Object.entries(statValues)) {
          if (existing[key] == null || existingIsOnlySportScore) { patch[key] = value; changed = true; }
        }
        if (changed) {
          if (existingIsOnlySportScore) patch.fuente = "SportScore (secundaria, sin verificar)";
          const { error } = await supabase.from("estadisticas_partido").update(patch).eq("partido_id", row.id);
          if (error) {
            persistenceOk = false;
            console.warn("sportscore_stats_update_failed", { match_id: row.id, error: error.message });
          }
        }
      }
    }
  }

  const now = new Date().toISOString();
  const isFinished = status === "finished" || String(detail.status ?? "").toLowerCase() === "finished";
  const finalHomeScore = parseScore(detail.home_score ?? fixture.home_score);
  const finalAwayScore = parseScore(detail.away_score ?? fixture.away_score);
  const nextRaw = mergeRawPayload(row.raw_payload, {
    sportscore: {
      ...(stored ?? {}), match_id: sportScoreId, detail_fetched_at: now, detail_attempted_at: now,
      status: isFinished ? "finished" : (fixture.status ?? stored.status),
      status_text: isFinished ? "Finished" : (fixture.status_text ?? stored.status_text),
      detail_status: isFinished ? "finished" : (detail.status ?? fixture.status),
      detail_snapshot: {
        incidents: Array.isArray(detail.incidents) ? detail.incidents : [],
        stats: Array.isArray(detail.stats) ? detail.stats : [],
        home_score: finalHomeScore, away_score: finalAwayScore,
        lineups: detail.lineups ?? null, venue: detail.venue ?? null,
        round: detail.round ?? null, status: detail.status ?? fixture.status ?? null,
      },
      archive_status: isFinished && persistenceOk ? "archived_secondary_pending_official_verification" :
        (isFinished ? "archive_write_incomplete" : "live_snapshot"),
      archived_at: isFinished && persistenceOk ? now : (stored.archived_at ?? null),
      verification: "unverified_secondary_source",
    },
  });
  const finalPatch: Record<string, unknown> = { raw_payload: nextRaw };
  if (isFinished) finalPatch.estado = "FINISHED";
  const sourceParts = String(row.fuente ?? "").toLowerCase().split("+").map((source) => source.trim()).filter(Boolean);
  const scoreManagedOnlyBySportScore = sourceParts.length > 0 && sourceParts.every((source) => source.includes("sportscore"));
  if (finalHomeScore != null && finalAwayScore != null &&
      (row.goles_local == null || row.goles_visitante == null || scoreManagedOnlyBySportScore)) {
    finalPatch.goles_local = finalHomeScore;
    finalPatch.goles_visitante = finalAwayScore;
    if (!sourceParts.some((source) => source.includes("sportscore"))) {
      finalPatch.fuente = [String(row.fuente ?? "").trim(), PROVIDER].filter(Boolean).join("+");
    }
  }
  const { error: rawError } = await supabase.from("partidos").update(finalPatch).eq("id", row.id);
  if (rawError) {
    console.warn("sportscore_detail_marker_failed", { match_id: row.id, error: rawError.message });
    return { ok: false, finished: isFinished };
  }
  return { ok: persistenceOk, finished: isFinished };
}

const LIVE_COMPETITION_IDS: Record<string, string> = Object.fromEntries(
  Object.entries(COMPETITION_SLUGS).map(([id, slug]) => [slug, id]),
);

export function filterSportScoreLiveFixtures(fixtures: any[]): any[] {
  return (fixtures ?? []).filter((fixture: any) =>
    String(fixture?.status ?? "").toLowerCase() === "live" &&
    Boolean(LIVE_COMPETITION_IDS[String(fixture?.competition_slug ?? "")])
  );
}

function previousUtcDate(dateText: string): string {
  const [year, month, day] = dateText.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day - 1)).toISOString().slice(0, 10);
}

export async function readSportScoreLiveMatchesFromDatabase(
  supabase: any, dateText: string,
): Promise<{ matches: any[]; finished_matches: any[]; updated_at: string | null; data_status: string }> {
  const now = new Date();
  const from = new Date(now.getTime() - 36 * 60 * 60 * 1000).toISOString();
  const to = new Date(now.getTime() + 12 * 60 * 60 * 1000).toISOString();
  const { data: rows, error } = await supabase.from("partidos")
    .select("id,fecha_utc,temporada,competid_id,jornada,estado,goles_local,goles_visitante,raw_payload,equipo_local:equipos!partidos_equipo_local_id_fkey(nombre),equipo_visitante:equipos!partidos_equipo_visitante_id_fkey(nombre)")
    .eq("temporada", "2026/27")
    .in("competid_id", ["39", "140", "135", "78", "61", "2"])
    .gte("fecha_utc", from).lt("fecha_utc", to)
    .order("fecha_utc", { ascending: false }).limit(300);
  if (error) throw new Error("No se pudo leer la caché compartida CANCHA: " + error.message);

  const sameDay = (rows ?? []).filter((row: any) => madridDate(row.fecha_utc) === dateText);
  const toMatch = (row: any) => {
    const sport = row.raw_payload?.sportscore ?? {};
    const snapshot = sport.detail_snapshot ?? {};
    const home = relationName(row.equipo_local);
    const away = relationName(row.equipo_visitante);
    const state = String(row.estado ?? "").toUpperCase();
    const status = state === "FINISHED" ? "finished" :
      (String(sport.status ?? state).toLowerCase() === "interrupted" ? "interrupted" : String(sport.status ?? state).toLowerCase());
    const incidents = Array.isArray(snapshot.incidents) ? sortSportScoreIncidents(snapshot.incidents) : [];
    const stats = Array.isArray(snapshot.stats) ? snapshot.stats : [];
    return {
      home, away,
      home_score: sport.home_score ?? snapshot.home_score ?? row.goles_local,
      away_score: sport.away_score ?? snapshot.away_score ?? row.goles_visitante,
      status,
      status_text: sport.status_text ?? (status === "finished" ? "Finished" : status.toUpperCase()),
      time: row.fecha_utc,
      live_minute: sport.live_minute ?? null,
      round: snapshot.round ?? row.jornada ?? null,
      venue: snapshot.venue ?? null,
      lineups: snapshot.lineups ?? null,
      incidents,
      stats,
      competition_id: String(row.competid_id),
      competition_slug: COMPETITION_SLUGS[String(row.competid_id)] ?? null,
      competition: ({ "39": "Premier League", "140": "LaLiga", "135": "Serie A", "78": "Bundesliga", "61": "Ligue 1", "2": "Champions League" } as Record<string, string>)[String(row.competid_id)] ?? "Fútbol",
      sportscore_match_id: sport.match_id ?? null,
      source: PROVIDER,
      detail_unavailable: !sport.detail_fetched_at,
      insight: buildSportScoreMatchInsight({ home, away, stats }),
      verification: "unverified_secondary_source",
      _last_synced_at: sport.last_synced_at ?? sport.detail_fetched_at ?? null,
    };
  };

  const liveRows = sameDay.filter((row: any) =>
    ["LIVE", "PAUSED", "IN_PLAY"].includes(String(row.estado ?? "").toUpperCase())
  );
  const finishedRows = sameDay.filter((row: any) =>
    String(row.estado ?? "").toUpperCase() === "FINISHED" &&
    row.raw_payload?.sportscore?.archive_status === "archived_secondary_pending_official_verification"
  ).sort((a: any, b: any) => Date.parse(String(b.fecha_utc)) - Date.parse(String(a.fecha_utc))).slice(0, 5);

  const matches = liveRows.map(toMatch);
  const finished_matches = finishedRows.map(toMatch);
  const stamps = [...matches, ...finished_matches]
    .map((match: any) => match._last_synced_at)
    .filter((value: any) => Boolean(value) && Number.isFinite(Date.parse(String(value))));
  const updated_at = stamps.length
    ? new Date(Math.max(...stamps.map((value: string) => Date.parse(value)))).toISOString()
    : null;
  for (const match of [...matches, ...finished_matches]) delete match._last_synced_at;
  const stale = updated_at ? Date.now() - Date.parse(updated_at) > 15 * 60 * 1000 : false;
  return {
    matches,
    finished_matches,
    updated_at,
    data_status: stale ? "stale" : (updated_at ? "fresh" : "no_recent_matches"),
  };
}

export async function fetchSportScoreLiveMatches(supabase: any, dateText: string): Promise<{ matches: any[]; finished_matches: any[]; updated_at: string }> {
  const utcToday = new Date().toISOString().slice(0, 10);
  const dates = [...new Set([utcToday, ...(utcToday === dateText ? [] : [previousUtcDate(dateText)])])];
  const liveById = new Map<string, any>(), finishedById = new Map<string, any>();
  let successfulQueries = 0;
  const dateResults = await Promise.all(dates.map(async (date) =>
    Promise.all(["live", "finished"].map(async (status) => {
      try {
        const payload = await fetchSportScoreViaDatabase(supabase, "fixtures", date, status);
        return { status, fixtures: Array.isArray(payload?.matches) ? payload.matches : [], ok: true };
      } catch (error) {
        console.warn("sportscore_fixtures_fetch_failed", { status, date, error: String(error) });
        return { status, fixtures: [], ok: false };
      }
    }))
  ));
  for (const resultSet of dateResults) for (const result of resultSet) {
    if (result.ok) successfulQueries++;
    for (const fixture of result.fixtures) {
      const status = String(fixture?.status ?? "").toLowerCase();
      if (!["live", "finished"].includes(status)) continue;
      if (!LIVE_COMPETITION_IDS[String(fixture?.competition_slug ?? "")]) continue;
      if (!fixture?.time || madridDate(fixture.time) !== dateText) continue;
      const id = sportScoreMatchIdFromUrl(fixture.url) ?? [fixture.competition_slug, fixture.home_slug, fixture.away_slug, fixture.time].join("|");
      (status === "live" ? liveById : finishedById).set(id, fixture);
    }
  }
  if (successfulQueries === 0) throw new Error("No se pudo consultar SportScore; no se puede afirmar que no haya partidos");

  const liveFixtures = [...liveById.values()];
  const finishedFixtures = [...finishedById.values()]
    .sort((a, b) => Date.parse(String(b.time)) - Date.parse(String(a.time))).slice(0, 5);
  const enrich = async (fixture: any, isFinished: boolean) => {
    const id = sportScoreMatchIdFromUrl(fixture.url);
    if (!id || (!isFinished && fixture.coverage_mlive !== true)) {
      return { ...fixture, competition_id: LIVE_COMPETITION_IDS[String(fixture.competition_slug)], sportscore_match_id: id, source: PROVIDER };
    }
    try {
      const payload = await fetchSportScoreViaDatabase(supabase, "match", id);
      const detail = payload?.match;
      return { ...fixture, ...(detail && typeof detail === "object" ? detail : {}),
        competition_id: LIVE_COMPETITION_IDS[String(fixture.competition_slug)], sportscore_match_id: id, source: PROVIDER };
    } catch (error) {
      console.warn("sportscore_live_detail_fetch_failed", { match_id: id, error: String(error) });
      return { ...fixture, competition_id: LIVE_COMPETITION_IDS[String(fixture.competition_slug)],
        sportscore_match_id: id, source: PROVIDER, detail_unavailable: true };
    }
  };
  const [matches, finished_matches] = await Promise.all([
    Promise.all(liveFixtures.map((fixture) => enrich(fixture, false))),
    Promise.all(finishedFixtures.map((fixture) => enrich(fixture, true))),
  ]);
  return { matches, finished_matches, updated_at: new Date().toISOString() };
}
export async function syncSportScoreForRange(
  supabase: any, from: Date, to: Date, localDateOnly?: string,
): Promise<{ checked: number; updated: number; details: number; archived: number }> {
  const { data: rows, error } = await supabase.from("partidos")
    .select("id,fecha_utc,temporada,competid_id,estado,goles_local,goles_visitante,api_fixture_id,fuente,raw_payload,equipo_local_id,equipo_visitante_id,equipo_local:equipos!partidos_equipo_local_id_fkey(nombre),equipo_visitante:equipos!partidos_equipo_visitante_id_fkey(nombre)")
    .eq("temporada", "2026/27").gte("fecha_utc", from.toISOString())
    .lt("fecha_utc", to.toISOString()).limit(500);
  if (error) throw new Error("SportScore: lectura de partidos: " + error.message);
  const eligible = (rows ?? []).filter((row: any) => {
    const state = String(row.estado ?? "").toUpperCase();
    const sport = row.raw_payload?.sportscore ?? {};
    const activeOrPendingFinal = state === "LIVE" || state === "PAUSED" ||
      state === "SCHEDULED" || state === "IN_PLAY" ||
      (state === "FINISHED" && sport.archive_status !== "archived_secondary_pending_official_verification");
    return Boolean(COMPETITION_SLUGS[String(row.competid_id ?? "")]) &&
      (!localDateOnly || madridDate(row.fecha_utc) === localDateOnly) && activeOrPendingFinal;
  });
  if (!eligible.length) return { checked: 0, updated: 0, details: 0, archived: 0 };

  const groups = new Map<string, { date: string; rows: any[] }>();
  for (const row of eligible) {
    const date = new Date(row.fecha_utc).toISOString().slice(0, 10);
    if (!groups.has(date)) groups.set(date, { date, rows: [] });
    groups.get(date)!.rows.push(row);
  }
  let updated = 0, details = 0, archived = 0;

  // Presupuesto de detalles: máximo 8 por ejecución y nunca repetir antes de 15 minutos.
  // Los finales pendientes tienen prioridad porque su detalle se archiva una sola vez.
  const nowMs = Date.now();
  const detailCandidates = eligible.filter((row: any) => {
    const state = String(row.estado ?? "").toUpperCase();
    const sport = row.raw_payload?.sportscore ?? {};
    if (state === "FINISHED" && sport.archive_status === "archived_secondary_pending_official_verification") return false;
    if (state !== "FINISHED" && state !== "LIVE" && state !== "PAUSED") return false;
    const fetchedAt = Date.parse(sport.detail_attempted_at ?? sport.detail_fetched_at ?? "") || 0;
    return !fetchedAt || nowMs - fetchedAt >= 15 * 60 * 1000;
  }).sort((a: any, b: any) => {
    const aFinal = String(a.estado ?? "").toUpperCase() === "FINISHED" ? 0 : 1;
    const bFinal = String(b.estado ?? "").toUpperCase() === "FINISHED" ? 0 : 1;
    if (aFinal !== bFinal) return aFinal - bFinal;
    const aAt = Date.parse(a.raw_payload?.sportscore?.detail_fetched_at ?? "") || 0;
    const bAt = Date.parse(b.raw_payload?.sportscore?.detail_fetched_at ?? "") || 0;
    return aAt - bAt;
  });
  const detailBudgetIds = new Set(detailCandidates.slice(0, 8).map((row: any) => Number(row.id)));

  await Promise.all([...groups.values()].map(async (group) => {
    const statusResults = await Promise.all(["live", "finished"].map(async (status) => {
      try {
        const payload = await fetchSportScoreViaDatabase(supabase, "fixtures", group.date, status);
        return Array.isArray(payload?.matches) ? payload.matches : [];
      } catch (fetchError) {
        console.warn("sportscore_fixtures_fetch_failed", { status, date: group.date, error: String(fetchError) });
        return [];
      }
    }));
    const fixtures = statusResults.flat();
    if (!fixtures.length) return;

    await Promise.all(group.rows.map(async (row: any) => {
      const home = normalizeSportScoreTeam(relationName(row.equipo_local));
      const away = normalizeSportScoreTeam(relationName(row.equipo_visitante));
      const expectedCompetition = COMPETITION_SLUGS[String(row.competid_id)];
      const fixture = fixtures.find((item: any) =>
        String(item?.competition_slug ?? "") === expectedCompetition &&
        normalizeSportScoreTeam(item?.home) === home && normalizeSportScoreTeam(item?.away) === away
      );
      if (!fixture) return;

      const mappedState = mapSportScoreStatus(fixture.status);
      const detailAlreadyFinished = row.raw_payload?.sportscore?.detail_status === "finished";
      const nextState = detailAlreadyFinished ? "FINISHED" : mappedState;
      const homeScore = parseScore(fixture.home_score), awayScore = parseScore(fixture.away_score);
      const currentState = String(row.estado ?? "").toUpperCase();
      const currentSource = String(row.fuente ?? "");
      const scoreSources = currentSource.toLowerCase().split("+").map((source) => source.trim()).filter(Boolean);
      const scoreManagedOnlyBySportScore = scoreSources.length > 0 && scoreSources.every((source) => source.includes("sportscore"));
      const canWriteScore = row.goles_local == null || row.goles_visitante == null || scoreManagedOnlyBySportScore;
      const patch: Record<string, unknown> = {};
      if (nextState === "FINISHED") patch.estado = "FINISHED";
      else if ((nextState === "LIVE" || nextState === "PAUSED") && currentState !== "FINISHED") patch.estado = nextState;
      else if (nextState === "POSTPONED") patch.estado = "POSTPONED";

      if (homeScore != null && awayScore != null && canWriteScore && ["LIVE", "PAUSED", "FINISHED"].includes(String(nextState))) {
        patch.goles_local = homeScore; patch.goles_visitante = awayScore;
        const sources = currentSource.split("+").map((x) => x.trim()).filter(Boolean);
        if (!sources.some((x) => x.toLowerCase() === "sportscore")) sources.push(PROVIDER);
        patch.fuente = sources.join("+") || PROVIDER;
      } else if (row.goles_local != null && row.goles_visitante != null && homeScore != null && awayScore != null &&
        (Number(row.goles_local) !== homeScore || Number(row.goles_visitante) !== awayScore)) {
        console.warn("sportscore_score_conflict_preserved", { match_id: row.id,
          existing: [row.goles_local, row.goles_visitante], sportscore: [homeScore, awayScore], source: currentSource });
      }

      const sportScoreId = sportScoreMatchIdFromUrl(fixture.url);
      const sportScoreRaw = {
        ...(row.raw_payload?.sportscore ?? {}), match_id: sportScoreId, status: nextState === "FINISHED" ? "finished" : fixture.status,
        status_text: nextState === "FINISHED" ? "Finished" : (fixture.status_text ?? null), live_minute: fixture.live_minute ?? null,
        home_score: homeScore, away_score: awayScore, competition_slug: expectedCompetition,
        last_synced_at: new Date().toISOString(), verification: "unverified_secondary_source",
      };
      patch.raw_payload = mergeRawPayload(row.raw_payload, { sportscore: sportScoreRaw });
      if (Object.keys(patch).length) {
        const { error: updateError } = await supabase.from("partidos").update(patch).eq("id", row.id);
        if (updateError) console.warn("sportscore_match_update_failed", { match_id: row.id, error: updateError.message });
        else if (patch.estado || patch.goles_local != null || patch.goles_visitante != null) updated++;
      }

      const needsFinalDetail = nextState === "FINISHED" &&
        row.raw_payload?.sportscore?.archive_status !== "archived_secondary_pending_official_verification";
      const shouldFetchDetail = (needsFinalDetail && detailBudgetIds.has(Number(row.id))) ||
        ((nextState === "LIVE" || nextState === "PAUSED") && detailBudgetIds.has(Number(row.id)));
      if (shouldFetchDetail && sportScoreId && (fixture.coverage_mlive === true || nextState === "FINISHED")) {
        const detailResult = await syncDetail(supabase, { ...row, raw_payload: patch.raw_payload }, fixture);
        details++;
        if (detailResult.finished && detailResult.ok) archived++;
      } else if (nextState === "FINISHED" && needsFinalDetail) {
        const pendingRaw = mergeRawPayload(row.raw_payload, { sportscore: {
          ...sportScoreRaw, archive_status: "pending_final_detail", archive_attempted_at: new Date().toISOString(),
        }});
        const { error: pendingError } = await supabase.from("partidos").update({ raw_payload: pendingRaw }).eq("id", row.id);
        if (pendingError) console.warn("sportscore_archive_pending_marker_failed", { match_id: row.id, error: pendingError.message });
      }
    }));
  }));
  return { checked: eligible.length, updated, details, archived };
}
