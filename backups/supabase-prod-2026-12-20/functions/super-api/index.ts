import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const TYPE_MAP: Record<number, string> = {
  42: "shots_total",
  86: "shots_on_target",
  41: "shots_off_target",
  58: "shots_blocked",
  52: "goals",
  79: "assists",
  56: "fouls_committed",
  96: "fouls_drawn",
  119: "minutes_played",
  118: "rating",
  80: "passes_total",
  116: "passes_accurate",
};

interface IngestRequest {
  dateFrom?: string;
  dateTo?: string;
  leagueIds?: number[];
  fixtureId?: number;
}

interface SportmonksDetail {
  type_id?: number;
  data?: {
    value?: number | Record<string, unknown> | null;
  };
}

interface SportmonksLineup {
  player_id: number;
  player_name?: string;
  team_id: number;
  type_id?: number;
  formation_field?: string | null;
  details?: SportmonksDetail[];
}

interface SportmonksFixture {
  id: number;
  league_id?: number;
  starting_at?: string;
  name?: string;
  state_id?: number;
  lineups?: SportmonksLineup[];
}

function normalizeLineups(fixtureId: number, lineups: SportmonksLineup[]) {
  return lineups.map((item) => {
    const row: Record<string, unknown> = {
      fixture_id: fixtureId,
      player_id: Number(item.player_id),
      player_name: item.player_name ?? "Unknown",
      team_id: Number(item.team_id),
      is_starter: item.type_id === 11,
      formation_field: item.formation_field ?? null,
      minutes_played: 0,
      rating: null,
      goals: 0,
      assists: 0,
      shots_total: 0,
      shots_on_target: 0,
      shots_off_target: 0,
      shots_blocked: 0,
      fouls_committed: 0,
      fouls_drawn: 0,
      passes_total: 0,
      passes_accurate: 0,
      updated_at: new Date().toISOString(),
    };

    for (const d of item.details ?? []) {
      const field = d.type_id !== undefined ? TYPE_MAP[Number(d.type_id)] : undefined;
      const val = d.data?.value;
      if (!field || val === undefined || val === null) continue;

      if (field === "rating") {
        row[field] = Number(val);
      } else if (typeof val === "object") {
        const total = (val as Record<string, unknown>).total;
        row[field] = Number(total ?? 0);
      } else {
        row[field] = Number(val);
      }
    }

    return row;
  });
}

async function fetchFinishedFixtures(
  token: string,
  dateFrom: string,
  dateTo: string,
  leagueIds: number[],
): Promise<SportmonksFixture[]> {
  const leaguesParam = leagueIds.join(",");
  const url =
    `https://api.sportmonks.com/v3/football/fixtures/between/${dateFrom}/${dateTo}` +
    `?api_token=${encodeURIComponent(token)}&filters=fixtureLeagues:${leaguesParam}`;

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Sportmonks fixtures error: ${res.status} ${await res.text()}`);
  }
  const json = await res.json();
  const list: SportmonksFixture[] = Array.isArray(json.data) ? json.data : [];
  return list.filter((f) => f.state_id === 5);
}

async function ingestSingleFixture(
  supabase: ReturnType<typeof createClient>,
  token: string,
  fixtureMeta: Partial<SportmonksFixture> & { id: number },
) {
  const fixtureId = Number(fixtureMeta.id);
  const typeIds = Object.keys(TYPE_MAP).join(",");
  const url =
    `https://api.sportmonks.com/v3/football/fixtures/${fixtureId}` +
    `?api_token=${encodeURIComponent(token)}` +
    `&include=lineups.details` +
    `&filters=lineupDetailTypes:${typeIds}`;

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Sportmonks fixture ${fixtureId} error: ${res.status} ${await res.text()}`);
  }

  const json = await res.json();
  const fixtureData: SportmonksFixture = json.data ?? {};
  const lineups = Array.isArray(fixtureData.lineups) ? fixtureData.lineups : [];
  const rows = normalizeLineups(fixtureId, lineups);

  if (rows.length > 0) {
    const { error: upsertStatsError } = await supabase
      .from("player_fixture_stats")
      .upsert(rows, { onConflict: "fixture_id,player_id" });
    if (upsertStatsError) {
      throw new Error(`Supabase upsert player_fixture_stats error: ${upsertStatsError.message}`);
    }
  }

  const { error: upsertProcessedError } = await supabase
    .from("sportmonks_processed_fixtures")
    .upsert(
      {
        fixture_id: fixtureId,
        league_id: Number(fixtureData.league_id ?? fixtureMeta.league_id ?? 0),
        starting_at: fixtureData.starting_at ?? fixtureMeta.starting_at ?? null,
        name: fixtureData.name ?? fixtureMeta.name ?? null,
        processed_at: new Date().toISOString(),
      },
      { onConflict: "fixture_id" },
    );

  if (upsertProcessedError) {
    throw new Error(
      `Supabase upsert sportmonks_processed_fixtures error: ${upsertProcessedError.message}`,
    );
  }

  return { fixture_id: fixtureId, players_upserted: rows.length };
}

Deno.serve(async (req) => {
  try {
    const sportmonksToken = Deno.env.get("SPORTMONKS_API_TOKEN");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!sportmonksToken || !supabaseUrl || !serviceRoleKey) {
      return new Response(
        JSON.stringify({
          error: "Faltan secretos en Supabase: SPORTMONKS_API_TOKEN, SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY",
        }),
        { status: 500, headers: { "Content-Type": "application/json" } },
      );
    }

    const body: IngestRequest = req.method === "POST"
      ? await req.json().catch(() => ({}))
      : {};

    const supabase = createClient(supabaseUrl, serviceRoleKey);

    // Modo directo sobre un partido concreto
    if (body.fixtureId) {
      const result = await ingestSingleFixture(supabase, sportmonksToken, {
        id: Number(body.fixtureId),
      });
      return new Response(JSON.stringify({ ok: true, processed: [result] }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    const dateFrom = body.dateFrom ?? "2026-12-01";
    const dateTo = body.dateTo ?? "2026-12-13";
    const leagueIds = body.leagueIds ?? [8, 82];

    const { data: processedRows, error: selectError } = await supabase
      .from("sportmonks_processed_fixtures")
      .select("fixture_id");

    if (selectError) {
      throw new Error(`Error leyendo procesados: ${selectError.message}`);
    }

    const processedSet = new Set<number>(
      (processedRows ?? []).map((r: { fixture_id: number }) => Number(r.fixture_id)),
    );

    const finished = await fetchFinishedFixtures(sportmonksToken, dateFrom, dateTo, leagueIds);
    const pending = finished.filter((f) => !processedSet.has(Number(f.id)));

    const results = [];
    for (const fix of pending) {
      results.push(await ingestSingleFixture(supabase, sportmonksToken, fix));
    }

    return new Response(
      JSON.stringify({
        ok: true,
        finished_count: finished.length,
        skipped_already_processed: finished.length - pending.length,
        newly_processed: results,
      }),
      { headers: { "Content-Type": "application/json" } },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return new Response(JSON.stringify({ ok: false, error: message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
});