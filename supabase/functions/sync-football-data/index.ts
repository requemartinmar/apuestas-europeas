import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

type Db = SupabaseClient<any, any, any, any, any>;

const FD_BASE = "https://api.football-data.org/v4";
const TEAM_ID_OFFSET = 7000000000000000;
const MATCH_ID_OFFSET = 8000000000000000;

const COMPETITIONS: Array<{ code: string; competidId: string; name: string }> = [
  { code: "PD", competidId: "140", name: "LaLiga" },
  { code: "PL", competidId: "39", name: "Premier League" },
  { code: "BL1", competidId: "78", name: "Bundesliga" },
  { code: "SA", competidId: "135", name: "Serie A" },
  { code: "CL", competidId: "2", name: "UEFA Champions League" },
];

const env = (key: string) => Deno.env.get(key)?.trim() ?? "";

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

function mapStatus(fdStatus: string | undefined): string {
  switch ((fdStatus ?? "").toUpperCase()) {
    case "FINISHED":
    case "AWARDED":
      return "FINISHED";
    case "IN_PLAY":
    case "PAUSED":
      return "LIVE";
    case "POSTPONED":
      return "POSTPONED";
    case "CANCELLED":
    case "SUSPENDED":
      return "CANCELLED";
    default:
      return "SCHEDULED";
  }
}

function formatSeason(season: any): string {
  const startYear = season?.startDate ? String(season.startDate).slice(0, 4) : "2026";
  const endYearShort = season?.endDate ? String(season.endDate).slice(2, 4) : "27";
  return `${startYear}/${endYearShort}`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

Deno.serve(async (req) => {
  try {
    const syncSecret = env("SYNC_FUNCTION_SECRET");
    if (syncSecret) {
      const provided = req.headers.get("x-sync-secret")?.trim() ?? "";
      if (provided !== syncSecret) {
        return reply({ error: "No autorizado" }, 401);
      }
    }

    const fdKey = env("FOOTBALL_DATA_API_KEY");
    if (!fdKey) {
      return reply({ error: "Falta FOOTBALL_DATA_API_KEY en secretos" }, 500);
    }

    const supabaseUrl = env("SUPABASE_URL");
    const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) {
      return reply({ error: "Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY" }, 500);
    }

    const db: Db = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    let payload: {
      codes?: string[];
      date_from?: string;
      date_to?: string;
      days_back?: number;
      days_ahead?: number;
      dry_run?: boolean;
    } = {};

    if (req.method === "POST") {
      try {
        payload = await req.json();
      } catch {
        payload = {};
      }
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    const daysBack = typeof payload.days_back === "number" && payload.days_back >= 0 ? payload.days_back : 3;
    const daysAhead = typeof payload.days_ahead === "number" && payload.days_ahead >= 0 ? payload.days_ahead : 4;

    const dateFrom = payload.date_from ||
      new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const dateTo = payload.date_to ||
      new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const dryRun = Boolean(payload.dry_run);

    const requestedCodes = Array.isArray(payload.codes) && payload.codes.length
      ? new Set(payload.codes.map((c) => String(c).toUpperCase()))
      : null;

    const targets = COMPETITIONS.filter((c) => !requestedCodes || requestedCodes.has(c.code));
    const summary: Array<Record<string, unknown>> = [];

    for (let i = 0; i < targets.length; i++) {
      if (i > 0) await sleep(6500); // Respeto de rate-limit en plan gratuito
      const comp = targets[i];
      const url = `${FD_BASE}/competitions/${comp.code}/matches?dateFrom=${dateFrom}&dateTo=${dateTo}`;

      const res = await fetch(url, {
        headers: { "X-Auth-Token": fdKey },
        signal: AbortSignal.timeout(15000),
      });

      if (!res.ok) {
        summary.push({ competition: comp.name, code: comp.code, error: `HTTP ${res.status}` });
        continue;
      }

      const data = await res.json();
      const matches: any[] = Array.isArray(data?.matches) ? data.matches : [];

      const teamsMap = new Map<number, Record<string, unknown>>();
      const matchRows: Array<Record<string, unknown>> = [];

      for (const m of matches) {
        if (!m?.id || !m?.homeTeam?.id || !m?.awayTeam?.id) continue;

        const homeFdId = Number(m.homeTeam.id);
        const awayFdId = Number(m.awayTeam.id);

        teamsMap.set(homeFdId, {
          id: TEAM_ID_OFFSET + homeFdId,
          nombre: m.homeTeam.name ?? m.homeTeam.shortName ?? `Team ${homeFdId}`,
          nombre_corto: m.homeTeam.tla ?? m.homeTeam.shortName ?? null,
          escudo_url: m.homeTeam.crest ?? null,
        });

        teamsMap.set(awayFdId, {
          id: TEAM_ID_OFFSET + awayFdId,
          nombre: m.awayTeam.name ?? m.awayTeam.shortName ?? `Team ${awayFdId}`,
          nombre_corto: m.awayTeam.tla ?? m.awayTeam.shortName ?? null,
          escudo_url: m.awayTeam.crest ?? null,
        });

        const estado = mapStatus(m.status);
        const ftHome = m.score?.fullTime?.home;
        const ftAway = m.score?.fullTime?.away;

        matchRows.push({
          id: MATCH_ID_OFFSET + Number(m.id),
          competid_id: comp.competidId,
          temporada: formatSeason(m.season),
          jornada: typeof m.matchday === "number" ? m.matchday : null,
          jornada_nombre: typeof m.matchday === "number" ? `Jornada ${m.matchday}` : (m.stage ?? null),
          fecha_utc: m.utcDate,
          equipo_local_id: TEAM_ID_OFFSET + homeFdId,
          equipo_visitante_id: TEAM_ID_OFFSET + awayFdId,
          goles_local: typeof ftHome === "number" ? ftHome : null,
          goles_visitante: typeof ftAway === "number" ? ftAway : null,
          estado,
          fuente: "football-data.org",
          sincronizado_at: new Date().toISOString(),
          raw_payload: m,
        });
      }

      if (!dryRun) {
        const teamList = Array.from(teamsMap.values());
        if (teamList.length) {
          const { error: tErr } = await db.from("equipos").upsert(teamList, { onConflict: "id" });
          if (tErr) {
            summary.push({ competition: comp.name, code: comp.code, error: `equipos: ${tErr.message}` });
            continue;
          }
        }
        if (matchRows.length) {
          const { error: mErr } = await db.from("partidos").upsert(matchRows, { onConflict: "id" });
          if (mErr) {
            summary.push({ competition: comp.name, code: comp.code, error: `partidos: ${mErr.message}` });
            continue;
          }
        }
      }

      summary.push({
        competition: comp.name,
        code: comp.code,
        fetchedMatches: matchRows.length,
        upsertedTeams: dryRun ? 0 : teamsMap.size,
        upsertedMatches: dryRun ? 0 : matchRows.length,
      });
    }

    return reply({
      ok: true,
      today: todayStr,
      dateFrom,
      dateTo,
      dryRun,
      summary,
    });
  } catch (err) {
    return reply({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
  }
});