import { createClient } from "npm:@supabase/supabase-js@2";

const env = (name: string) => Deno.env.get(name)?.trim() ?? "";
const DB_URL = env("SUPABASE_URL");
const SERVICE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");
const FOOTYSTATS_KEY = env("FOOTYSTATS_API_KEY");
const SYNC_SECRET = env("SYNC_FUNCTION_SECRET");
const API = "https://api.football-data-api.com";
const TZ = "Europe/Madrid";

type MatchRow = {
  id: number;
  fecha_utc: string;
  equipo_local_id: number;
  equipo_visitante_id: number;
  equipo_local?: { nombre?: string } | null;
  equipo_visitante?: { nombre?: string } | null;
};

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function norm(value: unknown): string {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(fc|cf|sc|ac|as|club|the)\b/g, " ").replace(/\s+/g, " ").trim();
}
function num(obj: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value;
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)) && Number(value) >= 0) return Number(value);
  }
  return null;
}
function dateKey(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return new Date(value * 1000).toISOString().slice(0, 10);
  if (typeof value === "string") {
    const d = new Date(value);
    if (Number.isFinite(d.getTime())) return d.toISOString().slice(0, 10);
  }
  return null;
}
function pickMatch(apiMatch: Record<string, unknown>, rows: MatchRow[]): MatchRow | null {
  const home = norm(apiMatch.home_name);
  const away = norm(apiMatch.away_name);
  const day = dateKey(apiMatch.date_unix ?? apiMatch.date);
  if (!home || !away || !day) return null;
  const candidates = rows.filter(row =>
    norm(row.equipo_local?.nombre) === home &&
    norm(row.equipo_visitante?.nombre) === away &&
    dateKey(row.fecha_utc) === day
  );
  return candidates.length === 1 ? candidates[0] : null;
}
function firstNumber(obj: Record<string, unknown>, keys: string[]): number | null {
  return num(obj, keys);
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return reply({ error: "method_not_allowed" }, 405);
  if (!SYNC_SECRET || request.headers.get("x-sync-secret") !== SYNC_SECRET) return reply({ error: "unauthorized" }, 401);
  if (!DB_URL || !SERVICE_KEY || !FOOTYSTATS_KEY) return reply({
    error: "missing_secrets",
    required: ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SYNC_FUNCTION_SECRET", "FOOTYSTATS_API_KEY"]
  }, 500);

  const payload = await request.json().catch(() => ({}));
  const seasonIds = Array.isArray(payload?.season_ids)
    ? payload.season_ids.map((v: unknown) => Number(v)).filter((v: number) => Number.isInteger(v) && v > 0).slice(0, 10)
    : [];
  if (!seasonIds.length) return reply({ error: "season_ids_required", hint: "Pass FootyStats season IDs after checking /league-list coverage." }, 400);

  const db = createClient(DB_URL, SERVICE_KEY, { auth: { persistSession: false } });
  const from = typeof payload?.from === "string" ? payload.from : "2026-07-01";
  const to = typeof payload?.to === "string" ? payload.to : new Date().toISOString().slice(0, 10);
  const { data: matches, error: matchError } = await db.from("partidos")
    .select("id,fecha_utc,equipo_local_id,equipo_visitante_id,equipo_local:equipos!partidos_equipo_local_id_fkey(nombre),equipo_visitante:equipos!partidos_equipo_visitante_id_fkey(nombre)")
    .eq("temporada", "2026/27").gte("fecha_utc", from + "T00:00:00Z").lte("fecha_utc", to + "T23:59:59Z");
  if (matchError) return reply({ error: "matches_query_failed", detail: matchError.message }, 500);

  const summary: Record<string, unknown>[] = [];
  let matched = 0, updated = 0, unmatched = 0, conflicts = 0;
  for (const seasonId of seasonIds) {
    const url = new URL(API + "/league-matches");
    url.searchParams.set("key", FOOTYSTATS_KEY);
    url.searchParams.set("season_id", String(seasonId));
    let response: Response;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(25000) });
    } catch (error) {
      summary.push({ season_id: seasonId, error: String(error).slice(0, 250) });
      continue;
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body?.success === false || body?.error) {
      summary.push({ season_id: seasonId, error: body?.message ?? body?.error ?? ("HTTP " + response.status) });
      continue;
    }
    const apiMatches = Array.isArray(body?.data) ? body.data : Array.isArray(body?.data?.matches) ? body.data.matches : [];
    let seasonMatched = 0, seasonUpdated = 0, seasonUnmatched = 0;
    for (const apiMatch of apiMatches as Record<string, unknown>[]) {
      const match = pickMatch(apiMatch, (matches ?? []) as MatchRow[]);
      if (!match) { seasonUnmatched++; continue; }
      seasonMatched++;
      const { data: existing, error: readError } = await db.from("estadisticas_partido").select("*").eq("partido_id", match.id).maybeSingle();
      if (readError) { conflicts++; continue; }

      // FootyStats is strictly secondary: preserve every non-null value already stored.
      const fields: Record<string, string[][]> = {
        tiros_totales_local: [["team_a_shots", "home_shots", "team_a_total_shots"]],
        tiros_totales_visitante: [["team_b_shots", "away_shots", "team_b_total_shots"]],
        tiros_puerta_local: [["team_a_shots_on_target", "home_shots_on_target", "team_a_shots_on_target"]],
        tiros_puerta_visitante: [["team_b_shots_on_target", "away_shots_on_target", "team_b_shots_on_target"]],
        corners_local: [["team_a_corners", "home_corners"]],
        corners_visitante: [["team_b_corners", "away_corners"]],
        tarjetas_amarillas_local: [["team_a_yellow_cards", "home_yellow_cards"]],
        tarjetas_amarillas_visitante: [["team_b_yellow_cards", "away_yellow_cards"]],
        tarjetas_rojas_local: [["team_a_red_cards", "home_red_cards"]],
        tarjetas_rojas_visitante: [["team_b_red_cards", "away_red_cards"]],
        faltas_local: [["team_a_fouls", "home_fouls"]],
        faltas_visitante: [["team_b_fouls", "away_fouls"]],
        posesion_local: [["team_a_possession", "home_possession"]],
        posesion_visitante: [["team_b_possession", "away_possession"]],
      };
      const patch: Record<string, unknown> = { partido_id: match.id, fuente: existing?.fuente ?? "footystats", capturado_at: new Date().toISOString(), raw_payload: existing?.raw_payload ?? apiMatch };
      let hasNewData = false;
      for (const [column, aliases] of Object.entries(fields)) {
        if (existing?.[column] !== null && existing?.[column] !== undefined) continue;
        const value = firstNumber(apiMatch, aliases[0]);
        if (value === null) continue;
        patch[column] = value;
        hasNewData = true;
      }
      if (!hasNewData) continue;
      // Do not label the row as exclusively FootyStats if it already contains primary-source fields.
      if (existing?.fuente) patch.fuente = existing.fuente + "+footystats";
      const { error: writeError } = await db.from("estadisticas_partido").upsert(patch, { onConflict: "partido_id" });
      if (writeError) { conflicts++; continue; }
      seasonUpdated++;
    }
    matched += seasonMatched; updated += seasonUpdated; unmatched += seasonUnmatched;
    summary.push({ season_id: seasonId, api_matches: apiMatches.length, matched: seasonMatched, updated: seasonUpdated, unmatched: seasonUnmatched });
  }
  return reply({ ok: true, source: "FootyStats secondary", from, to, matched, updated, unmatched, conflicts, summary });
});
