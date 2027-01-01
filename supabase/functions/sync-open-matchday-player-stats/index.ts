import { createClient } from "npm:@supabase/supabase-js@2";

const env = (key: string) => Deno.env.get(key)?.trim() ?? "";
const RAW_BASE = "https://raw.githubusercontent.com/oladeeayo/open-matchday/master/data";
const SEASON = (() => {
  const now = new Date();
  return now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
})();
const SEASON_CODE = String(SEASON % 100).padStart(2, "0") + String((SEASON + 1) % 100).padStart(2, "0");
const COMPETITIONS = [
  { id: 140, name: "LaLiga", folder: "ESP_1_la-liga" },
  { id: 39, name: "Premier League", folder: "ENG_1_premier-league" },
  { id: 78, name: "Bundesliga", folder: "GER_1_bundesliga" },
  { id: 135, name: "Serie A", folder: "ITA_1_serie-a" },
  { id: 61, name: "Ligue 1", folder: "FRA_1_ligue-1" },
  { id: 2, name: "UEFA Champions League", folder: "UEFA_1_champions-league" },
  { id: 3, name: "UEFA Europa League", folder: "UEFA_1_europa-league" },
  { id: 848, name: "UEFA Conference League", folder: "UEFA_1_conference-league" },
  { id: 5, name: "UEFA Nations League", folder: "UEFA_CUP_nations-league" },
] as const;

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
  "alaves": ["deportivo alaves"],
  "barcelona": ["fc barcelona"],
  "athletic": ["athletic club", "athletic bilbao"],
  "bayern": ["bayern munich", "fc bayern munchen"],
  "milan": ["ac milan"],
  "marseille": ["olympique marseille", "olympique de marseille"],
  "lyon": ["olympique lyonnais"],
  "monaco": ["as monaco"],
  "atletico madrid": ["club atletico de madrid", "atletico de madrid"],
  "getafe": ["getafe cf"],
  "rayo vallecano": ["rayo vallecano de madrid"],
  "racing santander": ["real racing club", "racing de santander"],
  "espanyol": ["rcd espanyol", "espanyol barcelona"],
  "levante": ["levante ud"],
  "real betis": ["real betis balompie"],
  "real sociedad": ["real sociedad de futbol"],
  "celta vigo": ["rc celta de vigo", "celta de vigo"],
  "osasuna": ["ca osasuna"],
  "cologne": ["koln", "1 fc koln", "fc koln"],
  "freiburg": ["sport club freiburg", "sport club freiburg"],
  "bayern munich": ["fc bayern munchen", "bayern munchen"],
  "mainz": ["1 fsv mainz 05", "fsv mainz 05"],
  "hamburg sv": ["hamburger sv"],
  "werder bremen": ["sv werder bremen"],
  "tsg hoffenheim": ["1899 hoffenheim", "tsg 1899 hoffenheim"],
  "bayer leverkusen": ["bayer 04 leverkusen"],
  "atalanta": ["atalanta bc"],
  "psv eindhoven": ["psv"],
  "slavia prague": ["slavia praha", "sk slavia praha"],
  "ajax amsterdam": ["ajax"],
  "red star belgrade": ["crvena zvezda"],
  "k benhavn": ["fc copenhagen", "copenhagen", "fc kopenhavn"],
  "heart of midlothian": ["hearts"],
  "inter d escaldes": ["inter club d escaldes"],
  "bosnia herzegovina": ["bosnia and herzegovina"],
  "turkiye": ["turkey"],
  "sparta prague": ["ac sparta praha", "sparta praha"],
  "omonia nicosia": ["omonia"],
  "anderlecht": ["rsc anderlecht"],
  "lyon": ["olympique lyonnais"],
  "hapoel beer": ["hapoel beer sheva", "hapoel be er sheva"],
  "dinamo zagreb": ["gnk dinamo zagreb"],
  "nk celje": ["celje"],
  "benfica": ["sl benfica"],
  "olympiacos": ["olympiacos piraeus"],
  "jagiellonia bialystok": ["jagiellonia"],
  "stade rennais": ["rennes", "stade rennais fc"],
  "ferencvaros": ["ferencvarosi tc", "ferencvaros tc"],
  "lillestrom": ["lillestrom sk"],
  "torreense": ["scu torreense"],
  "union st gilloise": ["royale union saint gilloise", "union saint gilloise"],
  "marseille": ["olympique marseille", "olympique de marseille"],
  "monaco": ["as monaco"],
};

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

function normalize(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(fc|cf|sc|ac|as|ssc|acf|ss|us|uc|rc|rcd|ud|cd|sd|ca|fk|sk|bk|sv|vfb|vfl|tsg|fsv|rb|1\.|1909|1907|1913|1899|1898|1904)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function parseNullableInt(raw: string | undefined): number | null {
  if (raw == null || raw.trim() === "") return null;
  const n = Number.parseInt(raw.trim(), 10);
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
    if (ch === '"') inQuotes = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(field);
      if (row.some((cell) => cell.trim() !== "")) rows.push(row);
      row = [];
      field = "";
      i++;
    } else if (ch === "\n" || ch === "\r") {
      row.push(field);
      if (row.some((cell) => cell.trim() !== "")) rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.trim() !== "")) rows.push(row);
  }
  if (rows.length < 2) return [];

  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((cells) => {
    const item: Record<string, string> = {};
    for (let i = 0; i < headers.length; i++) item[headers[i]] = cells[i] ?? "";
    return item;
  });
}

function chunks<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
  return result;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply({ error: "method_not_allowed" }, 405);

  const syncSecret = env("SYNC_FUNCTION_SECRET");
  if (!syncSecret || req.headers.get("x-sync-secret") !== syncSecret) {
    return reply({ error: "unauthorized" }, 401);
  }

  const supabaseUrl = env("SUPABASE_URL");
  const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    return reply({ error: "missing_supabase_secrets" }, 500);
  }

  const db = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const payload = await req.json().catch(() => ({}));
  const requestedIds = Array.isArray(payload?.competition_ids)
    ? new Set(payload.competition_ids.map((value: unknown) => Number(value)))
    : null;
  const daysBack = Math.min(Math.max(Number(payload?.days_back) || 365, 1), 365);
  const cutoff = new Date(Date.now() - daysBack * 86400000).toISOString();
  const dryRun = Boolean(payload?.dry_run);
  const targets = COMPETITIONS.filter((competition) =>
    !requestedIds || requestedIds.has(competition.id)
  );

  try {
    const { data: teams, error: teamsError } = await db
      .from("equipos")
      .select("id,nombre,nombre_corto");
    if (teamsError) throw new Error("No se pudieron leer los equipos: " + teamsError.message);

    const { data: aliases, error: aliasesError } = await db
      .from("equipo_alias")
      .select("equipo_id,hist_team");
    if (aliasesError) throw new Error("No se pudieron leer los alias: " + aliasesError.message);

    const teamNameById = new Map<string, string>();
    const candidatesByName = new Map<string, Set<string>>();
    const register = (name: unknown, id: unknown) => {
      const key = normalize(name);
      if (!key || id == null) return;
      const idText = String(id);
      if (!candidatesByName.has(key)) candidatesByName.set(key, new Set());
      candidatesByName.get(key)!.add(idText);
    };

    for (const team of teams ?? []) {
      teamNameById.set(String(team.id), String(team.nombre ?? ""));
      register(team.nombre, team.id);
      register(team.nombre_corto, team.id);
    }
    for (const alias of aliases ?? []) register(alias.hist_team, alias.equipo_id);

    const resolveTeamName = (raw: string): string => {
      const key = normalize(raw);
      const ids = new Set<string>();
      const variants = [key, ...(CANONICAL_ALIASES[key] ?? [])];
      for (const variant of variants) {
        for (const id of candidatesByName.get(normalize(variant)) ?? []) ids.add(id);
      }
      if (ids.size === 1) return teamNameById.get([...ids][0]) || raw.trim();

      // Match a unique full-token suffix/prefix, never an ambiguous short name.
      for (const [candidate, candidateIds] of candidatesByName) {
        if (candidate.length < 5 || key.length < 4) continue;
        if (
          candidate.endsWith(" " + key) ||
          key.endsWith(" " + candidate) ||
          candidate.startsWith(key + " ") ||
          key.startsWith(candidate + " ")
        ) {
          for (const id of candidateIds) ids.add(id);
        }
      }
      if (ids.size === 1) return teamNameById.get([...ids][0]) || raw.trim();
      return raw.trim();
    };

    const outcomes: Array<Record<string, unknown>> = [];
    let totalRows = 0;
    let totalUpserted = 0;

    for (const competition of targets) {
      try {
        const url = `${RAW_BASE}/${competition.folder}/players_${SEASON_CODE}.csv`;
        const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
        if (!response.ok) {
          outcomes.push({ competition: competition.name, status: "source_unavailable", http_status: response.status });
          continue;
        }

        const csv = await response.text();
        const parsed = parseCsvRows(csv);
        const rows: Record<string, unknown>[] = [];

        for (const item of parsed) {
          if (!item.date || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)) continue;
          const matchDate = new Date(item.date + "T23:59:59.999Z");
          if (!Number.isFinite(matchDate.getTime()) || matchDate.toISOString() < cutoff) continue;

          const playerId = parseNullableInt(item.player_id);
          const minutes = parseNullableInt(item.minutes);
          const playerName = String(item.name ?? "").trim();
          const rawTeam = String(item.team ?? "").trim();
          const home = String(item.home ?? "").trim();
          const away = String(item.away ?? "").trim();
          if (!playerId || !playerName || !rawTeam || !home || !away || minutes == null || minutes <= 0) continue;

          const shots = parseNullableInt(item.shots);
          const sot = parseNullableInt(item.sot);
          const fouls = parseNullableInt(item.fouls_committed);
          const yellow = parseNullableInt(item.yellow);
          const red = parseNullableInt(item.red);
          const goals = parseNullableInt(item.goals);
          const assists = parseNullableInt(item.assists);
          if ([shots, sot, fouls, yellow, red, goals, assists].every((value) => value === null)) continue;

          const fixtureKey = [
            item.date,
            normalize(home),
            normalize(away),
          ].join("|");

          rows.push({
            competition_id: competition.id,
            season: SEASON,
            fixture_key: fixtureKey,
            match_date: matchDate.toISOString(),
            home_team: home,
            away_team: away,
            team_name: resolveTeamName(rawTeam),
            side: item.side || null,
            player_id: playerId,
            player_name: playerName,
            position: item.position || null,
            is_starter: item.starter === "1",
            minutes_played: minutes,
            goals,
            assists,
            shots_total: shots,
            shots_on_target: sot,
            fouls_committed: fouls,
            fouls_drawn: parseNullableInt(item.fouls_suffered),
            yellow_cards: yellow,
            red_cards: red,
            source: "open-matchday",
            captured_at: new Date().toISOString(),
          });
        }

        totalRows += rows.length;
        if (!dryRun) {
          let saved = 0;
          for (const batch of chunks(rows, 500)) {
            const { error } = await db
              .from("open_matchday_player_match_stats")
              .upsert(batch, {
                onConflict: "competition_id,season,fixture_key,player_id",
                ignoreDuplicates: false,
              });
            if (error) throw new Error("Error guardando estadísticas: " + error.message);
            saved += batch.length;
          }
          totalUpserted += saved;
          outcomes.push({
            competition: competition.name,
            status: "ok",
            csv_rows: parsed.length,
            valid_player_appearances: rows.length,
            upserted: saved,
          });
        } else {
          outcomes.push({
            competition: competition.name,
            status: "dry_run",
            csv_rows: parsed.length,
            valid_player_appearances: rows.length,
          });
        }
      } catch (error) {
        outcomes.push({
          competition: competition.name,
          status: "error",
          error: String(error).slice(0, 350),
        });
      }
    }

    const failed = outcomes.some((item) => item.status === "error" || item.status === "source_unavailable");
    return reply({
      ok: !failed,
      season: SEASON_CODE,
      days_back: daysBack,
      dry_run: dryRun,
      competitions_checked: targets.length,
      valid_player_appearances: totalRows,
      upserted: totalUpserted,
      outcomes,
    }, failed ? 500 : 200);
  } catch (error) {
    return reply({ ok: false, error: String(error).slice(0, 500) }, 500);
  }
});
