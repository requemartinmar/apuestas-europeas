import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { consumeGlobalQuota, timingSafeEqual } from "../_shared/guard.ts";
import { isAuthorizedSyncSecret } from "./sync_secret_auth.ts";

const API_BASE = "https://api.oddspapi.io/v4";
const PROVIDER = "OddsPapi";
const DEFAULT_BOOKMAKERS = ["bet365", "pinnacle", "williamhill", "unibet", "bwin"];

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
    const markets = (bookData as any).markets ?? bookData;
    if (!markets || typeof markets !== "object") continue;

    for (const [marketKey, marketVal] of Object.entries(markets)) {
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
              casa_apuestas: bmName,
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

async function fetchFixtureOdds(apiKey: string, fixtureId: string, bookmakers: string[]): Promise<any | null> {
  const candidates = [
    `${API_BASE}/odds?apiKey=${encodeURIComponent(apiKey)}&fixtureId=${encodeURIComponent(fixtureId)}&bookmakers=${encodeURIComponent(bookmakers.join(","))}`,
    `${API_BASE}/odds?apiKey=${encodeURIComponent(apiKey)}&fixtureId=${encodeURIComponent(fixtureId)}`,
    `${API_BASE}/fixtures/${encodeURIComponent(fixtureId)}?apiKey=${encodeURIComponent(apiKey)}&bookmakers=${encodeURIComponent(bookmakers.join(","))}`,
    `${API_BASE}/fixtures/${encodeURIComponent(fixtureId)}?apiKey=${encodeURIComponent(apiKey)}`,
  ];
  const debugResponses: any[] = [];
  for (const rawUrl of candidates) {
    const res = await fetch(rawUrl, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text().catch(() => "");
    let payload: any = null;
    try { payload = JSON.parse(text); } catch { payload = null; }
    const item = Array.isArray(payload) ? payload[0] ?? null : Array.isArray(payload?.data) ? payload.data[0] ?? null : payload;
    if (res.ok && item && (item.bookmakers || item.odds || item.bookmakerOdds)) {
      return item;
    }
    debugResponses.push({
      path: rawUrl.split("?")[0].replace(API_BASE, ""),
      hasBmParam: rawUrl.includes("bookmakers="),
      status: res.status,
      preview: text.slice(0, 350),
    });
  }
  return { _debugOddsAttempts: debugResponses };
}

async function fetchOddsPapiEvents(apiKey: string, bookmakers: string[]): Promise<any[]> {
  const endpoints = [`${API_BASE}/fixtures`, `${API_BASE}/odds`];
  let lastError = "";
  for (const ep of endpoints) {
    const url = new URL(ep);
    url.searchParams.set("apiKey", apiKey);
    const nowIso = new Date().toISOString();
    const toIso = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    url.searchParams.set("sportId", "10");
    url.searchParams.set("from", nowIso);
    url.searchParams.set("to", toIso);
    url.searchParams.set("bookmakers", bookmakers.join(","));

    const res = await fetch(url.toString(), {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(45_000),
    });

    if (res.status === 429) {
      throw Object.assign(new Error("Límite del proveedor OddsPapi alcanzado."), { rateLimited: true });
    }
    if (res.status === 404) {
      lastError = `HTTP 404 en ${ep}`;
      continue;
    }
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`OddsPapi HTTP ${res.status}: ${errText.slice(0, 200)}`);
    }

    const payload = await res.json().catch(() => null);
    return Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload?.fixtures)
      ? payload.fixtures
      : Array.isArray(payload?.events)
      ? payload.events
      : [];
  }
  throw new Error(lastError || "No se pudo consultar OddsPapi.");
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

  const authorizedBySecret = isAuthorizedSyncSecret(req);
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

  const supabaseUrl = env("SUPABASE_URL");
  const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    return response({ status: "unavailable", message: "Faltan credenciales de Supabase en el servidor." }, 503);
  }

  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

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

  const bookmakers =
    Array.isArray(body?.bookmakers) && body.bookmakers.length
      ? body.bookmakers.map((b: any) => String(b).toLowerCase().trim()).filter((b: string) => b && b !== "betfair")
      : DEFAULT_BOOKMAKERS;

  const bookmakerErrors: Record<string, string> = {};
  let providerFixtures: any[] = [];

  try {
    providerFixtures = await fetchOddsPapiEvents(apiKey, bookmakers);
  } catch (e: any) {
    if (e?.rateLimited) {
      return response({ status: "rate_limited", message: e.message }, 429);
    }
    return response(
      { status: "provider_error", message: e instanceof Error ? e.message.slice(0, 240) : String(e) },
      502,
    );
  }

  const capturedAt = new Date().toISOString();
  const quoteRows: any[] = [];
  const matchResults: Array<{ id: number; matched: boolean; fixtureFound?: boolean; fixtureId?: string; quotes: number }> = [];
  let sampleOdds: unknown = null;
  const sampleFixtures: string[] = [];

  for (const m of matches) {
    const candidates = providerFixtures
      .filter((fx: any) => {
        const homeCandidates = [
          fx?.participant1Name,
          fx?.participant1ShortName,
          fx?.homeParticipantName,
          fx?.participant1?.name,
          fx?.home_team,
          fx?.homeTeam,
          fx?.home,
          fx?.teams?.home?.name,
        ].filter(Boolean).map(String);
        const awayCandidates = [
          fx?.participant2Name,
          fx?.participant2ShortName,
          fx?.awayParticipantName,
          fx?.participant2?.name,
          fx?.away_team,
          fx?.awayTeam,
          fx?.away,
          fx?.teams?.away?.name,
        ].filter(Boolean).map(String);

        const homeOk = homeCandidates.some((h) => teamsMatch(m.home, h));
        const awayOk = awayCandidates.some((a) => teamsMatch(m.away, a));
        if (!homeOk || !awayOk) return false;

        const mKick = Date.parse(m.kickoff);
        const fxKick = Date.parse(
          String(fx?.startTime ?? fx?.start_time ?? fx?.commence_time ?? fx?.kickoff_at ?? fx?.date ?? "")
        );
        if (Number.isFinite(mKick) && Number.isFinite(fxKick)) {
          return Math.abs(mKick - fxKick) <= 3 * 3600_000;
        }
        return true;
      })
      .sort((a: any, b: any) => {
        const aOdds = a?.hasOdds ? 0 : 1;
        const bOdds = b?.hasOdds ? 0 : 1;
        if (aOdds !== bOdds) return aOdds - bOdds;
        const mKick = Date.parse(m.kickoff);
        const aDiff = Math.abs(mKick - Date.parse(String(a?.startTime ?? "")));
        const bDiff = Math.abs(mKick - Date.parse(String(b?.startTime ?? "")));
        return (Number.isFinite(aDiff) ? aDiff : 1e12) - (Number.isFinite(bDiff) ? bDiff : 1e12);
      });
    const found = candidates[0];

    if (!found) {
      if (sampleFixtures.length < 8) { const matchingFx = providerFixtures.filter((x: any) => JSON.stringify(x).toLowerCase().includes("barcelona") || JSON.stringify(x).toLowerCase().includes("manchester")).slice(0, 5).map((x: any) => String(x.participant1Name) + " vs " + String(x.participant2Name) + " (" + String(x.startTime) + ")"); sampleFixtures.push(...matchingFx); }
      matchResults.push({ id: m.id, matched: false, fixtureFound: false, quotes: 0 });
      continue;
    }

    let fixtureWithOdds = found;
    let extracted = extractOddsRows(fixtureWithOdds, m.id, capturedAt);
    const fxId = String(found?.fixtureId ?? found?.id ?? "").trim();
    if (extracted.length === 0 && fxId) {
      const oddsPayload = await fetchFixtureOdds(apiKey, fxId, bookmakers);
      if (oddsPayload) {
        fixtureWithOdds = oddsPayload;
        extracted = extractOddsRows(fixtureWithOdds, m.id, capturedAt);
      }
    }
    quoteRows.push(...extracted);
    if (extracted.length === 0 && !sampleOdds) { sampleOdds = fixtureWithOdds; }
    matchResults.push({ id: m.id, matched: extracted.length > 0, fixtureFound: true, fixtureId: fxId, quotes: extracted.length });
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











