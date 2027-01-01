import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { consumeGlobalQuota, timingSafeEqual } from "../_shared/guard.ts";

const API_BASE = "https://api.oddspapi.io/v4";
const PROVIDER = "OddsPapi";
const TARGET_BOOKMAKERS = new Set(["bet365", "bet365.es", "betfair-ex", "betfair.es", "betfair"]);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sync-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const requestWindow = new Map<string, { count: number; resetAt: number }>();
const env = (name: string) => Deno.env.get(name)?.trim() ?? "";

function isAllowedPublicKey(req: Request): boolean {
  const expectedKey = env("PUBLIC_ODDS_SYNC_KEY");
  if (!expectedKey) return false;
  const authHeader = req.headers.get("authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  const apiKeyHeader = (req.headers.get("apikey") ?? "").trim();
  return timingSafeEqual(token, expectedKey) || timingSafeEqual(apiKeyHeader, expectedKey);
}

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

function normTeam(name: string): string {
  return String(name ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(fc|cf|sc|ac|as|rcd|cd|ud|sd|ca|ssc|rc|real|club|de|del|el|la|los|las)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function teamsMatch(a: string, b: string): boolean {
  const na = normTeam(a);
  const nb = normTeam(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length >= 4 && nb.length >= 4 && (na.includes(nb) || nb.includes(na))) return true;
  const ta = new Set(na.split(" ").filter((w) => w.length >= 3));
  const tb = new Set(nb.split(" ").filter((w) => w.length >= 3));
  if (!ta.size || !tb.size) return false;
  let common = 0;
  for (const w of ta) if (tb.has(w)) common++;
  return common >= Math.min(ta.size, tb.size) && common >= 1;
}

const ODDSPAPI_MARKETS: Record<string, string> = {
  "101": "1X2",
  "104": "BTTS",
  "105": "Doble Oportunidad",
  "106": "Total Goles",
};

const ODDSPAPI_OUTCOMES: Record<string, string> = {
  "101": "Local",
  "102": "Empate",
  "103": "Visitante",
  "104": "Sí",
  "105": "No",
};

function extractOddsRows(fixture: any, partidoId: number, capturedAt: string): any[] {
  const rows: any[] = [];
  const bookmakersObj = fixture?.bookmakerOdds ?? fixture?.bookmakers ?? fixture?.odds ?? {};
  const entries = Array.isArray(bookmakersObj)
    ? bookmakersObj.map((b: any) => [b?.slug ?? b?.bookmaker ?? b?.name ?? "unknown", b])
    : Object.entries(bookmakersObj);

  for (const [bookmaker, bookData] of entries) {
    if (!bookData || typeof bookData !== "object") continue;
    const bmName = String(bookmaker).toLowerCase();
    if (!TARGET_BOOKMAKERS.has(bmName)) continue;
    const storedBookmaker = bmName.startsWith("betfair") ? "Betfair" : "Bet365";
    const markets = (bookData as any).markets ?? bookData;
    if (!markets || typeof markets !== "object") continue;

    for (const [marketKey, marketVal] of Object.entries(markets)) {
      if (!new Set(["101", "104", "105", "106"]).has(String(marketKey))) continue;
      if (!marketVal || typeof marketVal !== "object") continue;
      if ((marketVal as any)?.marketActive === false) continue;

      const rawMarketName = String(
        (marketVal as any)?.marketName ?? (marketVal as any)?.name ?? (marketVal as any)?.key ?? marketKey
      ).trim();
      const marketName = ODDSPAPI_MARKETS[rawMarketName] ?? rawMarketName;

      const rawOutcomes = (marketVal as any).outcomes;
      const outcomes: any[] = Array.isArray(rawOutcomes)
        ? rawOutcomes
        : rawOutcomes && typeof rawOutcomes === "object"
        ? Object.entries(rawOutcomes).map(([k, v]: [string, any]) => ({ outcomeKey: k, ...(typeof v === "object" ? v : { price: v }) }))
        : Array.isArray(marketVal)
        ? marketVal
        : Object.entries(marketVal).map(([label, price]) => ({ label, price }));

      for (const out of outcomes) {
        if (!out || typeof out !== "object") continue;
        const outKey = String(out.outcomeKey ?? out.id ?? "").trim();

        if (out.players && typeof out.players === "object") {
          for (const [pKey, pVal] of Object.entries(out.players as Record<string, any>)) {
            if (!pVal || typeof pVal !== "object") continue;
            if (pVal.active === false) continue;
            const price = Number(pVal.price ?? pVal.odds ?? pVal.odd);
            if (!Number.isFinite(price) || price <= 1.01) continue;
            const rawSel = String(
              pVal.playerName ?? pVal.name ?? out.outcomeName ?? out.label ?? out.name ?? outKey ?? pKey
            ).trim();
            const selection = ODDSPAPI_OUTCOMES[rawSel] ?? rawSel;
            if (!selection) continue;
            rows.push({
              partido_id: partidoId,
              proveedor: PROVIDER,
              casa_apuestas: storedBookmaker,
              mercado: marketName,
              seleccion: selection,
              cuota: price,
              hora_captura: capturedAt,
            });
          }
          continue;
        }

        const price = Number((out as any)?.price ?? (out as any)?.odds ?? (out as any)?.odd);
        if (!Number.isFinite(price) || price <= 1.01) continue;
        const rawSel = String(
          (out as any)?.outcomeName ??
            (out as any)?.label ??
            (out as any)?.name ??
            (out as any)?.selection ??
            (out as any)?.outcome ??
            outKey
        ).trim();
        const selection = ODDSPAPI_OUTCOMES[rawSel] ?? rawSel;
        if (!selection) continue;

        rows.push({
          partido_id: partidoId,
          proveedor: PROVIDER,
          casa_apuestas: bmName,
          mercado: marketName,
          seleccion: selection,
          cuota: price,
          hora_captura: capturedAt,
        });
      }
    }
  }
  return rows;
}

async function consumeOddsPapiMonthlyQuota(): Promise<void> {
  const quota = await consumeGlobalQuota("oddspapi-monthly", 220, 30 * 24 * 60 * 60);
  if (!quota.ok) {
    throw Object.assign(new Error("Cuota mensual gratuita de OddsPapi agotada o no disponible."), { rateLimited: quota.status === 429 });
  }
}

async function fetchOddsPapiEvents(apiKey: string): Promise<any[]> {
  const url = new URL(`${API_BASE}/fixtures`);
  url.searchParams.set("apiKey", apiKey);
  url.searchParams.set("sportId", "10");
  url.searchParams.set("from", new Date().toISOString());
  url.searchParams.set("to", new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString());
  url.searchParams.set("statusId", "0");
  url.searchParams.set("hasOdds", "true");

  await consumeOddsPapiMonthlyQuota();
  const res = await fetch(url.toString(), {
    method: "GET",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(45_000),
  });
  const text = await res.text().catch(() => "");
  let payload: any = null;
  try { payload = JSON.parse(text); } catch { payload = null; }
  if (res.status === 429) {
    throw Object.assign(new Error("Límite del proveedor OddsPapi alcanzado."), { rateLimited: true });
  }
  if (!res.ok) throw new Error(`OddsPapi fixtures HTTP ${res.status}: ${text.slice(0, 180)}`);
  return Array.isArray(payload) ? payload
    : Array.isArray(payload?.data) ? payload.data
    : Array.isArray(payload?.fixtures) ? payload.fixtures
    : [];
}

async function fetchFixtureOdds(apiKey: string, fixtureId: string): Promise<any | null> {
  const url = new URL(`${API_BASE}/odds`);
  url.searchParams.set("apiKey", apiKey);
  url.searchParams.set("fixtureId", fixtureId);
  url.searchParams.set("bookmakers", "bet365,bet365.es,betfair-ex,betfair.es");
  await consumeOddsPapiMonthlyQuota();
  const res = await fetch(url.toString(), {
    method: "GET",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(45_000),
  });
  const text = await res.text().catch(() => "");
  let payload: any = null;
  try { payload = JSON.parse(text); } catch { payload = null; }
  if (res.status === 429) {
    throw Object.assign(new Error("Límite del proveedor OddsPapi alcanzado."), { rateLimited: true });
  }
  if (!res.ok) throw new Error(`OddsPapi odds HTTP ${res.status}: ${text.slice(0, 180)}`);
  if (Array.isArray(payload)) return payload[0] ?? null;
  if (Array.isArray(payload?.data)) return payload.data[0] ?? null;
  if (Array.isArray(payload?.fixtures)) return payload.fixtures[0] ?? null;
  return payload && typeof payload === "object" ? payload : null;
}

function findProviderFixture(match: { home: string; away: string; kickoff: string }, fixtures: any[]): any | null {
  const matchKickoff = Date.parse(match.kickoff);
  let best: any = null;
  let bestDiff = Infinity;
  for (const fx of fixtures) {
    const home = String(fx?.participant1Name ?? fx?.participant1ShortName ?? "");
    const away = String(fx?.participant2Name ?? fx?.participant2ShortName ?? "");
    if (!teamsMatch(match.home, home) || !teamsMatch(match.away, away)) continue;
    const fixtureKickoff = Date.parse(String(fx?.startTime ?? ""));
    const diff = Number.isFinite(matchKickoff) && Number.isFinite(fixtureKickoff)
      ? Math.abs(matchKickoff - fixtureKickoff)
      : 0;
    if (Number.isFinite(matchKickoff) && Number.isFinite(fixtureKickoff) && diff > 3 * 3600_000) continue;
    if (diff < bestDiff) { best = fx; bestDiff = diff; }
  }
  return best;
}

async function persistQuoteRows(db: any, quoteRows: any[]): Promise<{ stored: boolean; error?: string }> {
  const chunkSize = 200;
  for (let i = 0; i < quoteRows.length; i += chunkSize) {
    const part = quoteRows.slice(i, i + chunkSize);
    const { error } = await db.from("cuotas_mercado").insert(part);
    if (error) {
      if (error.code === "23505" || String(error.message ?? "").toLowerCase().includes("duplicate")) {
        for (const row of part) {
          const { error: singleErr } = await db.from("cuotas_mercado").insert(row);
          if (
            singleErr &&
            singleErr.code !== "23505" &&
            !String(singleErr.message ?? "").toLowerCase().includes("duplicate")
          ) {
            return { stored: false, error: singleErr.message };
          }
        }
        continue;
      }
      return { stored: false, error: error.message };
    }
  }
  return { stored: true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return response({ status: "method_not_allowed" }, 405);

  const supabaseUrl = env("SUPABASE_URL");
  const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    return response({ status: "unavailable", message: "Faltan credenciales de Supabase en el servidor." }, 503);
  }
  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  const syncSecret = req.headers.get("x-sync-secret")?.trim() ?? "";
  let authorizedBySecret = false;
  if (syncSecret) {
    const auth = await db.rpc("can_run_odds_sync", { p_secret: syncSecret });
    authorizedBySecret = !auth.error && auth.data === true;
  }
  if (!authorizedBySecret && !isAllowedPublicKey(req)) {
    return response({ status: "unauthorized" }, 401);
  }

  if (!authorizedBySecret) {
    const quota = await consumeGlobalQuota("oddspapi-live", 120, 3600);
    if (!quota.ok) {
      return response(
        {
          status: quota.status === 429 ? "rate_limited" : "unavailable",
          message:
            quota.status === 429
              ? "Límite global de consultas de cuotas alcanzado. Inténtalo más tarde."
              : "No se pudo comprobar la cuota de consultas.",
        },
        quota.status,
      );
    }

    const ip =
      req.headers.get("cf-connecting-ip") ??
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      "unknown";
    const now = Date.now();
    const current = requestWindow.get(ip);
    if (!current || now >= current.resetAt) {
      requestWindow.set(ip, { count: 1, resetAt: now + 60_000 });
    } else if (current.count >= 15) {
      return response({ status: "rate_limited", message: "Demasiadas peticiones desde esta IP." }, 429);
    } else {
      current.count += 1;
    }
  }

  let body: any = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  let matches: Array<{ id: number; home: string; away: string; kickoff: string }> = [];
  if (Array.isArray(body?.matches) && body.matches.length > 0) {
    matches = body.matches
      .map((m: any) => ({
        id: Number(m.id),
        home: String(m.home ?? "").trim(),
        away: String(m.away ?? "").trim(),
        kickoff: String(m.kickoff ?? ""),
      }))
      .filter((m: any) => Number.isFinite(m.id) && m.home && m.away);
  } else {
    const nowIso = new Date().toISOString();
    const untilIso = new Date(Date.now() + 72 * 3600_000).toISOString();
    const { data, error } = await db
      .from("partidos")
      .select(
        "id,fecha_utc,equipo_local:equipos!partidos_equipo_local_id_fkey(nombre),equipo_visitante:equipos!partidos_equipo_visitante_id_fkey(nombre)",
      )
      .eq("estado", "SCHEDULED")
      .gt("fecha_utc", nowIso)
      .lt("fecha_utc", untilIso)
      .order("fecha_utc", { ascending: true })
      .limit(30);
    if (error) {
      return response({ status: "unavailable", message: "Error leyendo partidos: " + error.message }, 502);
    }
    matches = (data ?? []).flatMap((m: any) => {
      const home = m.equipo_local?.nombre;
      const away = m.equipo_visitante?.nombre;
      return home && away
        ? [{ id: Number(m.id), home: String(home), away: String(away), kickoff: String(m.fecha_utc ?? "") }]
        : [];
    });
  }

  if (!matches.length) {
    return response({
      status: "ok",
      stored: false,
      matches: [],
      diagnostics: { verifiedQuotes: 0, bookmakerErrors: {}, note: "Sin partidos para sincronizar." },
    });
  }

  const apiKey = env("ODDSPAPI_API_KEY");
  if (!apiKey) {
    return response({ status: "unavailable", message: "ODDSPAPI_API_KEY no configurada." }, 503);
  }

  const bookmakerErrors: Record<string, string> = {};
  let providerFixtures: any[] = [];
  try {
    providerFixtures = await fetchOddsPapiEvents(apiKey);
  } catch (e: any) {
    if (e?.rateLimited) return response({ status: "rate_limited", message: e.message }, 429);
    return response(
      { status: "provider_error", message: e instanceof Error ? e.message.slice(0, 240) : String(e) },
      502,
    );
  }

  const capturedAt = new Date().toISOString();
  const quoteRows: any[] = [];
  const matchResults: Array<{ id: number; matched: boolean; fixtureFound?: boolean; fixtureId?: string; quotes: number }> = [];

  for (const m of matches) {
    const found = findProviderFixture(m, providerFixtures);
    if (!found) {
      matchResults.push({ id: m.id, matched: false, fixtureFound: false, quotes: 0 });
      continue;
    }

    const fixtureId = String(found.fixtureId ?? "");
    let fixtureWithOdds = found;
    if (fixtureId) {
      try {
        const oddsPayload = await fetchFixtureOdds(apiKey, fixtureId);
        if (oddsPayload) fixtureWithOdds = oddsPayload;
      } catch (e: any) {
        if (e?.rateLimited) return response({ status: "rate_limited", message: e.message }, 429);
        return response(
          { status: "provider_error", message: e instanceof Error ? e.message.slice(0, 240) : String(e) },
          502,
        );
      }
    }

    const extracted = extractOddsRows(fixtureWithOdds, m.id, capturedAt);
    quoteRows.push(...extracted);
    matchResults.push({
      id: m.id,
      matched: extracted.length > 0,
      fixtureFound: true,
      fixtureId,
      quotes: extracted.length,
    });
  }

  let stored = false;
  if (quoteRows.length > 0) {
    const res = await persistQuoteRows(db, quoteRows);
    stored = res.stored;
    if (!res.stored && res.error) {
      bookmakerErrors.cuotas_mercado = res.error;
    }
  }

  return response({
    status: "ok",
    stored,
    matches: matchResults,
    diagnostics: {
      verifiedQuotes: quoteRows.length,
      bookmakerErrors,
      requestedMatches: matches.length,
      providerFixturesCount: providerFixtures.length,
    },
  });
});











