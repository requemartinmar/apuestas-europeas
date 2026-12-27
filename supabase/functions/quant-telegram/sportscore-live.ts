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
  const request = await supabase.rpc(
    kind === "fixtures" ? "cancha_live_request_fixtures_status" : "cancha_live_request_match",
    kind === "fixtures" ? { p_date: value, p_status: status } : { p_match_id: value },
  );
  if (request.error) throw new Error("SportScore request RPC: " + request.error.message);
  const requestId = Number(request.data);
  if (!Number.isFinite(requestId)) throw new Error("SportScore request id inválido");
  for (let attempt = 0; attempt < 30; attempt++) {
    const read = await supabase.rpc("cancha_live_read_response", { p_request_id: requestId });
    if (read.error) throw new Error("SportScore response RPC: " + read.error.message);
    const result = read.data;
    if (result?.ready === true) {
      if (Number(result.status_code) < 200 || Number(result.status_code) >= 300) {
        throw new Error("SportScore HTTP " + result.status_code);
      }
      return result.body;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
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

async function syncDetail(supabase: any, row: any, fixture: any): Promise<void> {
  const sportScoreId = sportScoreMatchIdFromUrl(fixture?.url);
  if (!sportScoreId || fixture?.coverage_mlive !== true) return;

  const stored = row.raw_payload?.sportscore ?? {};
  const fetchedAt = stored.detail_fetched_at ? Date.parse(stored.detail_fetched_at) : 0;
  const status = String(fixture?.status ?? "").toLowerCase();
  if (status === "finished" && stored.detail_status === "finished" && fetchedAt > 0) return;

  let payload: any;
  try {
    payload = await fetchSportScoreViaDatabase(supabase, "match", sportScoreId);
  } catch (error) {
    console.warn("sportscore_detail_fetch_failed", { match_id: row.id, error: String(error) });
    return;
  }
  const detail = payload?.match;
  if (!detail || typeof detail !== "object") return;

  const eventRows = buildSportScoreEventRows(row, detail, sportScoreId);
  if (eventRows.length) {
    const { error } = await supabase.from("partido_eventos").upsert(eventRows, {
      onConflict: "partido_id,proveedor,event_key",
      ignoreDuplicates: false,
    });
    if (error) console.warn("sportscore_events_upsert_failed", { match_id: row.id, error: error.message });
  }

  const statValues = mapSportScoreStats(Array.isArray(detail.stats) ? detail.stats : []);
  if (Object.keys(statValues).length) {
    const { data: existing, error: readError } = await supabase
      .from("estadisticas_partido")
      .select("*")
      .eq("partido_id", row.id)
      .maybeSingle();
    if (readError) {
      console.warn("sportscore_stats_read_failed", { match_id: row.id, error: readError.message });
    } else {
      const now = new Date().toISOString();
      const raw = mergeRawPayload(existing?.raw_payload, {
        sportscore: {
          match_id: sportScoreId,
          stats: detail.stats,
          captured_at: now,
          verification: "unverified_secondary_source",
        },
      });
      if (!existing) {
        const { error } = await supabase.from("estadisticas_partido").insert({
          partido_id: Number(row.id),
          ...statValues,
          fuente: "SportScore (secundaria, sin verificar)",
          capturado_at: now,
          raw_payload: raw,
        });
        if (error) console.warn("sportscore_stats_insert_failed", { match_id: row.id, error: error.message });
      } else {
        const patch: Record<string, unknown> = { capturado_at: now, raw_payload: raw };
        let addedValues = 0;
        for (const [key, value] of Object.entries(statValues)) {
          if (existing[key] == null) {
            patch[key] = value;
            addedValues++;
          }
        }
        if (addedValues > 0) {
          const sources = String(existing.fuente ?? "").split("+").map((x) => x.trim()).filter(Boolean);
          if (!sources.some((x) => x.toLowerCase().includes("sportscore"))) sources.push("SportScore (secundaria, sin verificar)");
          patch.fuente = sources.join("+");
          const { error } = await supabase.from("estadisticas_partido").update(patch).eq("partido_id", row.id);
          if (error) console.warn("sportscore_stats_update_failed", { match_id: row.id, error: error.message });
        }
      }
    }
  }

  const nextRaw = mergeRawPayload(row.raw_payload, {
    sportscore: {
      ...(stored ?? {}),
      match_id: sportScoreId,
      detail_fetched_at: new Date().toISOString(),
      detail_status: detail.status ?? fixture.status,
      verification: "unverified_secondary_source",
    },
  });
  const { error: rawError } = await supabase.from("partidos").update({ raw_payload: nextRaw }).eq("id", row.id);
  if (rawError) console.warn("sportscore_detail_marker_failed", { match_id: row.id, error: rawError.message });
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

export async function fetchSportScoreLiveMatches(supabase: any, dateText: string): Promise<{ matches: any[]; updated_at: string }> {
  const utcToday = new Date().toISOString().slice(0, 10);
  const dates = [...new Set([utcToday, ...(utcToday === dateText ? [] : [previousUtcDate(dateText)])])];
  const fixturesById = new Map<string, any>();
  let successfulQueries = 0;

  for (const date of dates) {
    const url = API_BASE + "/api/v1/fixtures/?sport=football&date=" +
      encodeURIComponent(date) + "&status=live&limit=200";
    try {
      const payload = await fetchSportScoreViaDatabase(supabase, "fixtures", date);
      successfulQueries++;
      for (const fixture of filterSportScoreLiveFixtures(payload?.matches ?? [])) {
        if (!fixture?.time || madridDate(fixture.time) !== dateText) continue;
        const id = sportScoreMatchIdFromUrl(fixture.url) ?? [
          fixture.competition_slug, fixture.home_slug, fixture.away_slug, fixture.time,
        ].join("|");
        fixturesById.set(id, fixture);
      }
    } catch (error) {
      console.warn("sportscore_live_fixtures_fetch_failed", { date, error: String(error) });
    }
  }

  if (successfulQueries === 0) throw new Error("No se pudo consultar SportScore; no se puede afirmar que no haya partidos");
  const fixtures = [...fixturesById.values()];
  const matches = await Promise.all(fixtures.map(async (fixture) => {
    const id = sportScoreMatchIdFromUrl(fixture.url);
    if (!id || fixture.coverage_mlive !== true) {
      return {
        ...fixture,
        competition_id: LIVE_COMPETITION_IDS[String(fixture.competition_slug)],
        sportscore_match_id: id,
        source: PROVIDER,
      };
    }
    try {
      const payload = await fetchSportScoreViaDatabase(supabase, "match", id);
      const detail = payload?.match;
      return {
        ...fixture,
        ...(detail && typeof detail === "object" ? detail : {}),
        competition_id: LIVE_COMPETITION_IDS[String(fixture.competition_slug)],
        sportscore_match_id: id,
        source: PROVIDER,
      };
    } catch (error) {
      console.warn("sportscore_live_detail_fetch_failed", { match_id: id, error: String(error) });
      return {
        ...fixture,
        competition_id: LIVE_COMPETITION_IDS[String(fixture.competition_slug)],
        sportscore_match_id: id,
        source: PROVIDER,
        detail_unavailable: true,
      };
    }
  }));

  return { matches, updated_at: new Date().toISOString() };
}

export async function syncSportScoreForRange(
  supabase: any,
  from: Date,
  to: Date,
  localDateOnly?: string,
): Promise<{ checked: number; updated: number; details: number }> {
  const { data: rows, error } = await supabase
    .from("partidos")
    .select("id,fecha_utc,temporada,competid_id,estado,goles_local,goles_visitante,api_fixture_id,fuente,raw_payload,equipo_local_id,equipo_visitante_id,equipo_local:equipos!partidos_equipo_local_id_fkey(nombre),equipo_visitante:equipos!partidos_equipo_visitante_id_fkey(nombre)")
    .eq("temporada", "2026/27")
    .gte("fecha_utc", from.toISOString())
    .lt("fecha_utc", to.toISOString())
    .limit(500);
  if (error) throw new Error("SportScore: lectura de partidos: " + error.message);

  const eligible = (rows ?? []).filter((row: any) =>
    COMPETITION_SLUGS[String(row.competid_id ?? "")] &&
    (!localDateOnly || madridDate(row.fecha_utc) === localDateOnly)
  );
  if (!eligible.length) return { checked: 0, updated: 0, details: 0 };

  const groups = new Map<string, { date: string; rows: any[] }>();
  for (const row of eligible) {
    const date = new Date(row.fecha_utc).toISOString().slice(0, 10);
    const key = date;
    if (!groups.has(key)) groups.set(key, { date, rows: [] });
    groups.get(key)!.rows.push(row);
  }

  let updated = 0;
  let details = 0;
  for (const group of groups.values()) {
    const fixtures: any[] = [];
    for (const status of ["live", "finished"]) {
      try {
        const payload = await fetchSportScoreViaDatabase(supabase, "fixtures", group.date, status);
        fixtures.push(...(Array.isArray(payload?.matches) ? payload.matches : []));
      } catch (fetchError) {
        console.warn("sportscore_fixtures_fetch_failed", {
          status, date: group.date, error: String(fetchError),
        });
      }
    }
    if (!fixtures.length) continue;
    for (const row of group.rows) {
      const home = normalizeSportScoreTeam(relationName(row.equipo_local));
      const away = normalizeSportScoreTeam(relationName(row.equipo_visitante));
      const expectedCompetition = COMPETITION_SLUGS[String(row.competid_id)];
      const fixture = fixtures.find((item: any) =>
        String(item?.competition_slug ?? "") === expectedCompetition &&
        normalizeSportScoreTeam(item?.home) === home &&
        normalizeSportScoreTeam(item?.away) === away
      );
      if (!fixture) continue;

      const nextState = mapSportScoreStatus(fixture.status);
      const homeScore = parseScore(fixture.home_score);
      const awayScore = parseScore(fixture.away_score);
      const currentState = String(row.estado ?? "").toUpperCase();
      const currentSource = String(row.fuente ?? "");
      const scoreManagedBySportScore = currentSource.toLowerCase().includes("sportscore");
      const hasCurrentScore = row.goles_local != null && row.goles_visitante != null;
      const canWriteScore = !hasCurrentScore || scoreManagedBySportScore;

      const patch: Record<string, unknown> = {};
      if (nextState === "FINISHED") {
        patch.estado = "FINISHED";
      } else if (nextState === "LIVE" || nextState === "PAUSED") {
        if (currentState !== "FINISHED") patch.estado = nextState;
      } else if (nextState === "POSTPONED") {
        patch.estado = "POSTPONED";
      }

      if (homeScore != null && awayScore != null && canWriteScore &&
          (nextState === "LIVE" || nextState === "PAUSED" || nextState === "FINISHED")) {
        patch.goles_local = homeScore;
        patch.goles_visitante = awayScore;
        const sources = currentSource.split("+").map((x) => x.trim()).filter(Boolean);
        if (!sources.some((x) => x.toLowerCase() === "sportscore")) sources.push(PROVIDER);
        patch.fuente = sources.join("+") || PROVIDER;
      } else if (hasCurrentScore && homeScore != null && awayScore != null &&
          (Number(row.goles_local) !== homeScore || Number(row.goles_visitante) !== awayScore)) {
        console.warn("sportscore_score_conflict_preserved", {
          match_id: row.id,
          existing: [row.goles_local, row.goles_visitante],
          sportscore: [homeScore, awayScore],
          source: currentSource,
        });
      }

      const sportScoreId = sportScoreMatchIdFromUrl(fixture.url);
      const sportScoreRaw = {
        ...(row.raw_payload?.sportscore ?? {}),
        match_id: sportScoreId,
        status: fixture.status,
        status_text: fixture.status_text ?? null,
        live_minute: fixture.live_minute ?? null,
        home_score: homeScore,
        away_score: awayScore,
        competition_slug: group.slug,
        last_synced_at: new Date().toISOString(),
        verification: "unverified_secondary_source",
      };
      patch.raw_payload = mergeRawPayload(row.raw_payload, { sportscore: sportScoreRaw });

      if (Object.keys(patch).length) {
        const { error: updateError } = await supabase.from("partidos").update(patch).eq("id", row.id);
        if (updateError) {
          console.warn("sportscore_match_update_failed", { match_id: row.id, error: updateError.message });
        } else if (patch.estado || patch.goles_local != null || patch.goles_visitante != null) {
          updated++;
        }
      }

      const matchIsRecent = Date.now() - new Date(row.fecha_utc).getTime() <= 36 * 60 * 60 * 1000;
      const needsFinalDetail = nextState === "FINISHED" &&
        (currentState !== "FINISHED" || (matchIsRecent && row.raw_payload?.sportscore?.detail_status !== "finished"));
      const shouldFetchDetail = nextState === "LIVE" || nextState === "PAUSED" || needsFinalDetail;
      if (shouldFetchDetail && fixture.coverage_mlive === true && sportScoreId) {
        await syncDetail(supabase, { ...row, raw_payload: patch.raw_payload }, fixture);
        details++;
      }
    }
  }
  return { checked: eligible.length, updated, details };
}
