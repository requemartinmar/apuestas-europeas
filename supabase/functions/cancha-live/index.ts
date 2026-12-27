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
async function fetchJson(url: string): Promise<any> {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "Accept": "application/json, text/plain, */*",
      "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
      "Referer": "https://sportscore.com/",
      "Origin": "https://sportscore.com",
    },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error("SportScore HTTP " + response.status);
  return await response.json();
}
function matchIdFromUrl(value: unknown): string | null {
  const parts = String(value ?? "").split("/").filter(Boolean);
  const last = parts[parts.length - 1] ?? "";
  return /^[a-z0-9]{10,24}$/i.test(last) ? last : null;
}
async function loadLiveMatches() {
  const today = madridDate(new Date());
  const fixturesById = new Map<string, any>();
  const utcToday = new Date().toISOString().slice(0, 10);
  const dates = [...new Set([utcToday, ...(utcToday === today ? [] : [previousUtcDate(today)])])];
  for (const date of dates) {
    const url = API_BASE + "/api/v1/fixtures/?sport=football&date=" +
      encodeURIComponent(date) + "&status=live&limit=200";
    try {
      const payload = await fetchJson(url);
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
  const fixtures = [...fixturesById.values()];
  const matches = await Promise.all(fixtures.map(async (fixture) => {
    const id = matchIdFromUrl(fixture.url);
    if (!id || fixture.coverage_mlive !== true) return fixture;
    try {
      const payload = await fetchJson(
        API_BASE + "/api/v1/match/?sport=football&id=" + encodeURIComponent(id),
      );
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
      error: "No se pudo consultar SportScore", season: "2026/27", matches: [],
    }), { status: 502, headers: corsHeaders });
  }
});
