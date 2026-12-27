import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildSportScoreMatchInsight, sortSportScoreIncidents, syncSportScoreForRange } from "./sportscore-live.ts";
const API_BASE = "https://sportscore.com";
const COMPETITION_SLUGS = new Set([
  "english-premier-league", "spanish-la-liga", "italian-serie-a",
  "bundesliga", "french-ligue-1", "uefa-champions-league",
]);
const COMPETITION_IDS_BY_SLUG = new Map([
  ["english-premier-league", "39"],
  ["spanish-la-liga", "140"],
  ["italian-serie-a", "135"],
  ["bundesliga", "78"],
  ["french-ligue-1", "61"],
  ["uefa-champions-league", "2"],
]);
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};
let cachedAt = 0;
let cachedPayload: any = null;

function madridDate(value: string | Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date(value));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return get("year") + "-" + get("month") + "-" + get("day");
}
function previousUtcDate(dateText: string): string {
  const [year, month, day] = dateText.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day - 1)).toISOString().slice(0, 10);
}
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";

async function rpc(name: string, args: Record<string, unknown>): Promise<any> {
  const response = await fetch(SUPABASE_URL + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: {
      "apikey": SERVICE_ROLE_KEY,
      "Authorization": "Bearer " + SERVICE_ROLE_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error("Supabase RPC " + name + " HTTP " + response.status);
  return await response.json();
}

async function fetchSportScoreViaDatabase(kind: "fixtures" | "match", value: string, status = "live"): Promise<any> {
  const rawRequestId = await rpc(
    kind === "fixtures" ? "cancha_live_request_fixtures_status" : "cancha_live_request_match",
    kind === "fixtures" ? { p_date: value, p_status: status } : { p_match_id: value },
  );
  const requestId = Number(Array.isArray(rawRequestId) ? rawRequestId[0] : rawRequestId);
  if (!Number.isFinite(requestId)) throw new Error("SportScore request id inválido");
  for (let attempt = 0; attempt < 80; attempt++) {
    const rawRead = await rpc("cancha_live_read_response", { p_request_id: requestId });
    const read = Array.isArray(rawRead) ? rawRead[0] : rawRead;
    if (read?.ready === true) {
      if (Number(read.status_code) < 200 || Number(read.status_code) >= 300) {
        throw new Error("SportScore HTTP " + read.status_code);
      }
      return read.body;
    }
    await new Promise((resolve) => setTimeout(resolve, 700));
  }
  console.warn("cancha_live_response_poll_timeout", { request_id: requestId, kind, value, status });
  throw new Error("Timeout esperando respuesta SportScore");
}
function matchIdFromUrl(value: unknown): string | null {
  const parts = String(value ?? "").split("/").filter(Boolean);
  const last = parts[parts.length - 1] ?? "";
  return /^[a-z0-9]{10,24}$/i.test(last) ? last : null;
}
async function loadLiveMatchesFromDatabase(supabase: any) {
  const now = new Date();
  const today = madridDate(now);
  const from = new Date(now.getTime() - 36 * 60 * 60 * 1000).toISOString();
  const to = new Date(now.getTime() + 12 * 60 * 60 * 1000).toISOString();
  const { data: rows, error } = await supabase.from("partidos")
    .select("id,fecha_utc,temporada,competid_id,jornada,estado,goles_local,goles_visitante,raw_payload,equipo_local:equipos!partidos_equipo_local_id_fkey(nombre),equipo_visitante:equipos!partidos_equipo_visitante_id_fkey(nombre)")
    .eq("temporada", "2026/27")
    .in("competid_id", ["39", "140", "135", "78", "61", "2"])
    .gte("fecha_utc", from).lt("fecha_utc", to)
    .order("fecha_utc", { ascending: false }).limit(300);
  if (error) throw new Error("No se pudo leer la caché compartida CANCHA: " + error.message);

  const sameDay = (rows ?? []).filter((row: any) => madridDate(row.fecha_utc) === today);
  const toMatch = (row: any) => {
    const sport = row.raw_payload?.sportscore ?? {};
    const snapshot = sport.detail_snapshot ?? {};
    const local = Array.isArray(row.equipo_local) ? row.equipo_local[0] : row.equipo_local;
    const visitor = Array.isArray(row.equipo_visitante) ? row.equipo_visitante[0] : row.equipo_visitante;
    const status = String(sport.status ?? row.estado ?? "").toLowerCase();
    const incidents = Array.isArray(snapshot.incidents) ? sortSportScoreIncidents(snapshot.incidents) : [];
    const stats = Array.isArray(snapshot.stats) ? snapshot.stats : [];
    return {
      home: String(local?.nombre ?? "Local"),
      away: String(visitor?.nombre ?? "Visitante"),
      home_score: sport.home_score ?? snapshot.home_score ?? row.goles_local,
      away_score: sport.away_score ?? snapshot.away_score ?? row.goles_visitante,
      status: status === "finished" ? "finished" : status,
      status_text: sport.status_text ?? (status === "finished" ? "Finished" : status.toUpperCase()),
      time: row.fecha_utc,
      live_minute: sport.live_minute ?? null,
      round: snapshot.round ?? row.jornada ?? null,
      venue: snapshot.venue ?? null,
      lineups: snapshot.lineups ?? null,
      incidents,
      stats,
      competition_id: String(row.competid_id),
      sportscore_match_id: sport.match_id ?? null,
      source: "SportScore",
      detail_unavailable: !sport.detail_fetched_at,
      insight: buildSportScoreMatchInsight({ home: local?.nombre, away: visitor?.nombre, stats }),
      verification: "unverified_secondary_source",
      _last_synced_at: sport.last_synced_at ?? sport.detail_fetched_at ?? null,
    };
  };

  const liveRows = sameDay.filter((row: any) => ["LIVE", "PAUSED", "IN_PLAY"].includes(String(row.estado ?? "").toUpperCase()));
  const finishedRows = sameDay.filter((row: any) =>
    String(row.estado ?? "").toUpperCase() === "FINISHED" &&
    row.raw_payload?.sportscore?.archive_status === "archived_secondary_pending_official_verification"
  ).sort((a: any, b: any) => Date.parse(String(b.fecha_utc)) - Date.parse(String(a.fecha_utc))).slice(0, 5);

  const matches = liveRows.map(toMatch);
  const finished_matches = finishedRows.map(toMatch);
  const stamps = [...matches, ...finished_matches].map((m: any) => m._last_synced_at).filter(Boolean);
  const updated_at = stamps.length ? new Date(Math.max(...stamps.map((v: string) => Date.parse(v)))).toISOString() : null;
  for (const match of [...matches, ...finished_matches]) delete match._last_synced_at;
  const stale = updated_at ? Date.now() - Date.parse(updated_at) > 15 * 60 * 1000 : false;

  return {
    status: "ok",
    season: "2026/27",
    matches,
    finished_matches,
    updated_at,
    data_status: stale ? "stale" : (updated_at ? "fresh" : "no_recent_matches"),
    attribution: "Powered by SportScore",
    source_note: "Lectura compartida desde Supabase. SportScore es una fuente secundaria gratuita; datos sin verificación oficial.",
  };
}
Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const requestUrl = new URL(request.url);
  if (requestUrl.pathname.endsWith("/sync")) {
    const suppliedSecret = request.headers.get("x-cron-secret") ?? "";
    if (!CRON_SECRET || suppliedSecret !== CRON_SECRET) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });
    }
    try {
      const now = new Date();
      const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const result = await syncSportScoreForRange(
        supabase,
        new Date(now.getTime() - 18 * 60 * 60 * 1000),
        new Date(now.getTime() + 12 * 60 * 60 * 1000),
      );
      return new Response(JSON.stringify({ status: "ok", season: "2026/27", ...result, updated_at: now.toISOString() }), {
        headers: corsHeaders,
      });
    } catch (error) {
      console.error("cancha_live_final_sync_failed", error);
      return new Response(JSON.stringify({ status: "error", error: "No se pudieron guardar los resultados finales" }), {
        status: 502, headers: corsHeaders,
      });
    }
  }
  if (request.method !== "GET" && request.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405, headers: corsHeaders,
    });
  }
  try {
    if (cachedPayload && Date.now() - cachedAt < 45000) {
      return new Response(JSON.stringify(cachedPayload), { headers: corsHeaders });
    }
    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const payload = await loadLiveMatchesFromDatabase(supabase);
    cachedAt = Date.now();
    cachedPayload = payload;
    return new Response(JSON.stringify(payload), { headers: corsHeaders });
  } catch (error) {
    console.error("cancha_live_failed", error);
    if (cachedPayload) {
      return new Response(JSON.stringify({
        ...cachedPayload,
        data_status: "stale",
        stale: true,
        stale_reason: "No se pudo leer la última actualización de Supabase; se muestran los últimos datos disponibles.",
      }), { status: 200, headers: corsHeaders });
    }
    return new Response(JSON.stringify({
      status: "error", error: "No hay datos guardados disponibles", season: "2026/27", matches: [],
      data_status: "unavailable",
    }), { status: 502, headers: corsHeaders });
  }
});
