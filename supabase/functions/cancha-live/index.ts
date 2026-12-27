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
async function loadLiveMatches() {
  let successfulFixtureQueries = 0;
  const today = madridDate(new Date());
  const fixturesById = new Map<string, any>();
  const utcToday = new Date().toISOString().slice(0, 10);
  const dates = [...new Set([utcToday, ...(utcToday === today ? [] : [previousUtcDate(today)])])];

  const dateResults = await Promise.all(dates.map(async (date) =>
    Promise.all(["live", "finished"].map(async (status) => {
      try {
        const payload = await fetchSportScoreViaDatabase("fixtures", date, status);
        return { status, fixtures: Array.isArray(payload?.matches) ? payload.matches : [], ok: true };
      } catch (error) {
        console.warn("cancha_live_fixtures_failed", date, status, String(error));
        return { status, fixtures: [], ok: false };
      }
    }))
  ));

  for (const resultSet of dateResults) for (const result of resultSet) {
    if (result.ok) successfulFixtureQueries++;
    for (const fixture of result.fixtures) {
      const status = String(fixture?.status ?? "").toLowerCase();
      if (!["live", "finished"].includes(status)) continue;
      if (!COMPETITION_SLUGS.has(String(fixture?.competition_slug ?? ""))) continue;
      if (!fixture?.time || madridDate(fixture.time) !== today) continue;
      const id = matchIdFromUrl(fixture.url) ?? [fixture.competition_slug, fixture.home_slug, fixture.away_slug, fixture.time].join("|");
      fixturesById.set(id, fixture);
    }
  }

  if (successfulFixtureQueries === 0) throw new Error("No se pudo consultar SportScore desde Supabase");
  const fixtures = [...fixturesById.values()];
  const liveFixtures = fixtures.filter((fixture) => String(fixture.status).toLowerCase() === "live");
  const finishedFixtures = fixtures.filter((fixture) => String(fixture.status).toLowerCase() === "finished")
    .sort((a, b) => Date.parse(String(b.time)) - Date.parse(String(a.time))).slice(0, 5);

  const enrich = async (fixture: any, isFinished: boolean) => {
    const id = matchIdFromUrl(fixture.url);
    let match = { ...fixture };
    if (id && (isFinished || fixture.coverage_mlive === true)) {
      try {
        const payload = await fetchSportScoreViaDatabase("match", id);
        if (payload?.match && typeof payload.match === "object") match = { ...match, ...payload.match };
      } catch (error) {
        console.warn("cancha_live_detail_failed", id, String(error));
        match.detail_unavailable = true;
      }
    }
    const incidents = sortSportScoreIncidents(Array.isArray(match.incidents) ? match.incidents : []);
    return {
      ...match,
      incidents,
      competition_id: COMPETITION_IDS_BY_SLUG.get(String(fixture.competition_slug)) ?? null,
      sportscore_match_id: id,
      source: "SportScore",
      insight: buildSportScoreMatchInsight(match),
    };
  };

  const [matches, finished_matches] = await Promise.all([
    Promise.all(liveFixtures.map((fixture) => enrich(fixture, false))),
    Promise.all(finishedFixtures.map((fixture) => enrich(fixture, true))),
  ]);
  return {
    season: "2026/27",
    matches,
    finished_matches,
    updated_at: new Date().toISOString(),
    attribution: "Powered by SportScore",
    source_note: "Fuente secundaria gratuita; datos no verificados por la competición.",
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
        new Date(now.getTime() - 36 * 60 * 60 * 1000),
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
    const payload = await loadLiveMatches();
    cachedAt = Date.now();
    cachedPayload = payload;
    return new Response(JSON.stringify(payload), { headers: corsHeaders });
  } catch (error) {
    console.error("cancha_live_failed", error);
    return new Response(JSON.stringify({
      status: "error", error: "No se pudo consultar SportScore", season: "2026/27", matches: [],
    }), { status: 502, headers: corsHeaders });
  }
});
