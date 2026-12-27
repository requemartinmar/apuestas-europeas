import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { readSportScoreLiveMatchesFromDatabase, syncSportScoreForRange } from "./sportscore-live.ts";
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
  const reserved = await rpc("cancha_live_reserve_api_request", { p_daily_limit: 5000 });
  const allowed = Array.isArray(reserved) ? reserved[0] : reserved;
  if (allowed !== true) throw new Error("Presupuesto diario de SportScore agotado; se detienen las consultas externas hasta el siguiente día UTC");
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
  return await readSportScoreLiveMatchesFromDatabase(supabase, madridDate(new Date()));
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
