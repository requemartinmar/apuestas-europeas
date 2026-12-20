import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

type Db = SupabaseClient<any, any, any, any, any>;

const RAW_BASE = "https://raw.githubusercontent.com/oladeeayo/open-matchday/master/data";
const SEASON_CODE = "2627";

const COMPETITION_FOLDERS: Array<{ id: string; folder: string; name: string }> = [
  { id: "140", folder: "ESP_1_la-liga", name: "LaLiga" },
  { id: "39", folder: "ENG_1_premier-league", name: "Premier League" },
  { id: "78", folder: "GER_1_bundesliga", name: "Bundesliga" },
  { id: "135", folder: "ITA_1_serie-a", name: "Serie A" },
  { id: "2", folder: "UEFA_1_champions-league", name: "UEFA Champions League" },
  { id: "3", folder: "UEFA_1_europa-league", name: "UEFA Europa League" },
  { id: "848", folder: "UEFA_1_conference-league", name: "UEFA Conference League" },
];

/** Equivalencias canonicas para abreviaturas habituales en CSV externos */
const CANONICAL_ALIASES: Record<string, string[]> = {
  "man city": ["manchester city"],
  "man utd": ["manchester united"],
  "nott m forest": ["nottingham forest"],
  "spurs": ["tottenham hotspur", "tottenham"],
  "atleti": ["atletico madrid", "club atletico de madrid", "atletico de madrid"],
  "atletico de madrid": ["club atletico de madrid", "atletico madrid"],
  "b dortmund": ["borussia dortmund"],
  "paris": ["paris saint germain", "psg"],
  "inter": ["internazionale", "inter milan", "internazionale milano"],
  "internazionale": ["inter", "inter milan", "internazionale milano"],
  "s bratislava": ["slovan bratislava"],
  "shakhtar": ["shakhtar donetsk"],
  "r racing club": ["racing santander", "real racing club", "racing de santander"],
  "rc deportivo": ["deportivo la coruna", "deportivo de la coruna"],
  "deportivo": ["deportivo la coruna", "deportivo de la coruna"],
  "celta": ["celta vigo", "celta de vigo"],
  "sporting cp": ["sporting lisbon", "sporting clube de portugal"],
  "aek athens": ["pae aek", "aek atinas", "aek"],
  "lens": ["racing club de lens", "rc lens"],
  "leipzig": ["rb leipzig", "rasenballsport leipzig"],
  "club brugge": ["club brujas", "brujas"],
};

const env = (key: string) => Deno.env.get(key)?.trim() ?? "";

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

function normalizeTeamName(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(fc|cf|sc|ac|as|ssc|acf|ss|us|uc|rc|rcd|ud|cd|sd|ca|fk|sk|bk|sv|vfb|vfl|tsg|fsv|rb|1\.|1909|1907|1913|1899|1898|1904)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function parseNullableInt(raw: string | undefined): number | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number.parseInt(trimmed, 10);
  return Number.isFinite(n) ? n : null;
}

function parseCsvRows(csvText: string): Array<Record<string, string>> {
  const clean = csvText.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(field);
      field = "";
      if (row.some((cell) => cell.trim() !== "")) rows.push(row);
      row = [];
      i++;
    } else if (ch === "\n" || ch === "\r") {
      row.push(field);
      field = "";
      if (row.some((cell) => cell.trim() !== "")) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.trim() !== "")) rows.push(row);
  }

  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  const objects: Array<Record<string, string>> = [];

  for (let r = 1; r < rows.length; r++) {
    const line = rows[r];
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = line[c] ?? "";
    }
    objects.push(obj);
  }
  return objects;
}

function dayDiffAbs(utcIso: string, yyyyMmDd: string): number {
  const matchDayMs = Date.parse(`${yyyyMmDd}T12:00:00Z`);
  const rowMs = Date.parse(utcIso);
  if (!Number.isFinite(matchDayMs) || !Number.isFinite(rowMs)) return Number.POSITIVE_INFINITY;
  return Math.abs(rowMs - matchDayMs) / (1000 * 60 * 60 * 24);
}

Deno.serve(async (req) => {
  try {
    const syncSecret = env("SYNC_FUNCTION_SECRET");
    if (syncSecret) {
      const provided = req.headers.get("x-sync-secret")?.trim() ?? "";
      if (provided !== syncSecret) {
        return reply({ error: "No autorizado" }, 401);
      }
    }

    const supabaseUrl = env("SUPABASE_URL");
    const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) {
      return reply({ error: "Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY" }, 500);
    }

    const db: Db = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    let payload: { competition_ids?: string[]; days_back?: number; dry_run?: boolean } = {};
    if (req.method === "POST") {
      try {
        payload = await req.json();
      } catch {
        payload = {};
      }
    }

    const requestedIds = Array.isArray(payload.competition_ids) && payload.competition_ids.length
      ? new Set(payload.competition_ids.map(String))
      : null;
    const daysBack = typeof payload.days_back === "number" && payload.days_back > 0
      ? payload.days_back
      : 30;
    const dryRun = Boolean(payload.dry_run);

    const targets = COMPETITION_FOLDERS.filter((c) => !requestedIds || requestedIds.has(c.id));

    const { data: equiposRows, error: eqErr } = await db.from("equipos").select("id,nombre,nombre_corto");
    if (eqErr) throw eqErr;

    const { data: aliasRows } = await db.from("equipo_alias").select("equipo_id,hist_team");

    const normToEquipoIds = new Map<string, Set<string>>();
    const allNormalizedEntries: Array<{ norm: string; id: string }> = [];

    const registerAlias = (norm: string, id: unknown) => {
      if (!norm || id == null) return;
      const key = String(id);
      if (!normToEquipoIds.has(norm)) normToEquipoIds.set(norm, new Set());
      if (!normToEquipoIds.get(norm)!.has(key)) {
        normToEquipoIds.get(norm)!.add(key);
        allNormalizedEntries.push({ norm, id: key });
      }
    };

    for (const eq of equiposRows ?? []) {
      registerAlias(normalizeTeamName(eq.nombre), eq.id);
      registerAlias(normalizeTeamName(eq.nombre_corto), eq.id);
    }
    for (const al of aliasRows ?? []) {
      registerAlias(normalizeTeamName(al.hist_team), al.equipo_id);
    }

    const resolveCandidates = (rawName: string): Set<string> => {
      const norm = normalizeTeamName(rawName);
      const result = new Set<string>();
      if (!norm) return result;

      const variants = [norm, ...(CANONICAL_ALIASES[norm] ?? [])];
      for (const v of variants) {
        for (const id of normToEquipoIds.get(v) ?? []) {
          result.add(id);
        }
      }
      if (result.size > 0) return result;

      // Fallback por subcadena/palabra completa cuando un nombre es prefijo o parte de otro (>= 5 chars)
      for (const v of variants) {
        if (v.length < 5) continue;
        for (const entry of allNormalizedEntries) {
          if (
            entry.norm === v ||
            entry.norm.startsWith(`${v} `) ||
            entry.norm.endsWith(` ${v}`) ||
            entry.norm.includes(` ${v} `) ||
            v.startsWith(`${entry.norm} `)
          ) {
            result.add(entry.id);
          }
        }
      }
      return result;
    };

    const cutoffIso = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000).toISOString();
    const summary: Array<Record<string, unknown>> = [];

    for (const comp of targets) {
      const url = `${RAW_BASE}/${comp.folder}/results_${SEASON_CODE}.csv`;
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) {
        summary.push({ competition: comp.name, error: `HTTP ${res.status}` });
        continue;
      }

      const csvText = await res.text();
      const csvRows = parseCsvRows(csvText).filter((r) => {
        if (!r.date) return false;
        const rowIso = `${r.date}T${(r.time || "12:00").slice(0, 5)}:00Z`;
        return rowIso >= cutoffIso;
      });

      const { data: partidosRows, error: pErr } = await db
        .from("partidos")
        .select("id,fecha_utc,equipo_local_id,equipo_visitante_id,estado")
        .eq("competid_id", comp.id)
        .eq("estado", "FINISHED")
        .gte("fecha_utc", cutoffIso);

      if (pErr) {
        summary.push({ competition: comp.name, error: pErr.message });
        continue;
      }

      const matchIds = (partidosRows ?? []).map((p) => p.id);
      const existingByMatch = new Map<string, Record<string, unknown>>();

      if (matchIds.length) {
        const { data: statsRows } = await db
          .from("estadisticas_partido")
          .select("*")
          .in("partido_id", matchIds);

        for (const st of statsRows ?? []) {
          existingByMatch.set(String(st.partido_id), st);
        }
      }

      let matched = 0;
      let upserted = 0;
      let unmatched = 0;

      for (const r of csvRows) {
        const homeCandidates = resolveCandidates(r.home);
        const awayCandidates = resolveCandidates(r.away);

        const candidateMatch = (partidosRows ?? []).find((p) => {
          if (dayDiffAbs(p.fecha_utc, r.date) > 1.5) return false;
          const hOk = homeCandidates.has(String(p.equipo_local_id));
          const aOk = awayCandidates.has(String(p.equipo_visitante_id));
          return hOk && aOk;
        });

        if (!candidateMatch) {
          unmatched++;
          continue;
        }

        matched++;
        const existing = existingByMatch.get(String(candidateMatch.id)) ?? {};
        const fallbackSource = r.source ? `open-matchday:${r.source.trim()}` : "open-matchday";

        const pickStat = (col: string, csvVal: number | null) => {
          const current = existing[col];
          if (current !== null && current !== undefined) return current;
          return csvVal;
        };

        const rowToUpsert = {
          partido_id: candidateMatch.id,
          tiros_totales_local: pickStat("tiros_totales_local", parseNullableInt(r.home_shots)),
          tiros_totales_visitante: pickStat("tiros_totales_visitante", parseNullableInt(r.away_shots)),
          tiros_puerta_local: pickStat("tiros_puerta_local", parseNullableInt(r.home_target)),
          tiros_puerta_visitante: pickStat("tiros_puerta_visitante", parseNullableInt(r.away_target)),
          faltas_local: pickStat("faltas_local", parseNullableInt(r.home_fouls)),
          faltas_visitante: pickStat("faltas_visitante", parseNullableInt(r.away_fouls)),
          corners_local: pickStat("corners_local", parseNullableInt(r.home_corners)),
          corners_visitante: pickStat("corners_visitante", parseNullableInt(r.away_corners)),
          tarjetas_amarillas_local: pickStat("tarjetas_amarillas_local", parseNullableInt(r.home_yellow)),
          tarjetas_amarillas_visitante: pickStat("tarjetas_amarillas_visitante", parseNullableInt(r.away_yellow)),
          tarjetas_rojas_local: pickStat("tarjetas_rojas_local", parseNullableInt(r.home_red)),
          tarjetas_rojas_visitante: pickStat("tarjetas_rojas_visitante", parseNullableInt(r.away_red)),
          fuente: existing.fuente ?? fallbackSource,
          capturado_at: new Date().toISOString(),
        };

        if (!dryRun) {
          const { error: uErr } = await db
            .from("estadisticas_partido")
            .upsert(rowToUpsert, { onConflict: "partido_id" });
          if (!uErr) upserted++;
        } else {
          upserted++;
        }
      }

      summary.push({
        competition: comp.name,
        csvRecentRows: csvRows.length,
        finishedDbMatches: (partidosRows ?? []).length,
        matched,
        upserted,
        unmatched,
      });
    }

    return reply({ ok: true, season: SEASON_CODE, daysBack, dryRun, summary });
  } catch (err) {
    return reply({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
  }
});