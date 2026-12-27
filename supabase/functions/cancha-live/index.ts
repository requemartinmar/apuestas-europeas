import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { syncSportScoreForRange } from "../quant-telegram/sportscore-live.ts";
const API_BASE = "https://sportscore.com";
const COMPETITION_SLUGS = new Set([
  "english-premier-league", "spanish-la-liga", "italian-serie-a",
  "bundesliga", "french-ligue-1", "uefa-champions-league",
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

async function fetchSportScoreViaDatabase(kind: "fixtures" | "match", value: string): Promise<any> {
  const requestId = await rpc(
    kind === "fixtures" ? "cancha_live_request_fixtures" : "cancha_live_request_match",
    kind === "fixtures" ? { p_date: value } : { p_match_id: value },
  );
  for (let attempt = 0; attempt < 30; attempt++) {
    const result = await rpc("cancha_live_read_response", { p_request_id: Number(requestId) });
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
  for (const date of dates) {
    try {
      const payload = await fetchSportScoreViaDatabase("fixtures", date);
      successfulFixtureQueries++;
      for (const fixture of payload?.matches ?? []) {
        if (String(fixture?.status ?? "").toLowerCase() !== "live") continue;
        if (!COMPETITION_SLUGS.has(String(fixture?.competition_slug ?? ""))) continue;
        if (!fixture?.time || madridDate(fixture.time) !== today) continue;
        const id = matchIdFromUrl(fixture.url) ?? [
          fixture.competition_slug, fixture.home_slug, fixture.away_slug, fixture.time,
        ].join("|");
        fixturesById.set(id, fixture);
      }
    } catch (error) {
      console.warn("cancha_live_fixtures_failed", date, String(error));
    }
  }
  if (successfulFixtureQueries === 0) throw new Error("No se pudo consultar SportScore desde Supabase");
  const fixtures = [...fixturesById.values()];
  const matches = await Promise.all(fixtures.map(async (fixture) => {
    const id = matchIdFromUrl(fixture.url);
    if (!id || fixture.coverage_mlive !== true) return fixture;
    try {
      const payload = await fetchSportScoreViaDatabase("match", id);
      return { ...fixture, ...(payload?.match ?? {}) };
    } catch (error) {
      console.warn("cancha_live_detail_failed", id, String(error));
      return fixture;
    }
  }));
  return {
    season: "2026/27",
    matches,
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
        new Date(now.getTime() - 4 * 24 * 60 * 60 * 1000),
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
