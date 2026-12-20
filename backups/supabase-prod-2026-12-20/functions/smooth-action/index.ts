import { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

interface PlayerAverageRow {
  player_id: number;
  player_name: string;
  games_l5: number;
  games_l10: number;
  avg_minutes_l5: number;
  avg_rating_l5: number | null;
  avg_shots_l5: number;
  avg_shots_l10: number;
  hit_1plus_shot_l5: number;
  hit_2plus_shots_l5: number;
  avg_sot_l5: number;
  avg_sot_l10: number;
  hit_1plus_sot_l5: number;
  hit_2plus_sot_l5: number;
  avg_fouls_committed_l5: number;
  avg_fouls_committed_l10: number;
  hit_1plus_foul_l5: number;
  hit_2plus_fouls_l5: number;
  avg_fouls_drawn_l5: number;
  goals_l5: number;
  assists_l5: number;
}

interface RecentAppearanceRow {
  fixture_name: string | null;
  starting_at: string | null;
  is_starter: boolean;
  minutes_played: number;
  goals: number;
  assists: number;
  shots_total: number;
  shots_on_target: number;
  fouls_committed: number;
  fouls_drawn: number;
  rating: number | null;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export async function getPlayerStatsReport(
  supabase: SupabaseClient,
  rawQuery: string,
): Promise<string> {
  const query = rawQuery.trim();
  if (query.length < 3) {
    return "Escribe al menos 3 letras del nombre del jugador. Ejemplo: <code>/jugador Haaland</code>";
  }

  // 1. Buscar coincidencias en v_player_averages
  const { data: matches, error: avgError } = await supabase
    .from("v_player_averages")
    .select("*")
    .ilike("player_name", `%${query}%`)
    .order("games_l5", { ascending: false })
    .limit(5);

  if (avgError) {
    return `Error consultando estadísticas: ${escapeHtml(avgError.message)}`;
  }

  if (!matches || matches.length === 0) {
    return `No hay registros con minutos para "<b>${escapeHtml(query)}</b>" en los partidos ingestados.`;
  }

  // Si hay varios jugadores distintos con apellido común y ninguno coincide exacto
  const exact = matches.find(
    (m: PlayerAverageRow) => m.player_name.toLowerCase() === query.toLowerCase(),
  );
  const player: PlayerAverageRow = exact ?? matches[0];

  // 2. Traer las últimas 5 apariciones cronológicas del jugador elegido
  const { data: recent, error: recentError } = await supabase
    .from("v_player_recent_appearances")
    .select(
      "fixture_name, starting_at, is_starter, minutes_played, goals, assists, shots_total, shots_on_target, fouls_committed, fouls_drawn, rating",
    )
    .eq("player_id", player.player_id)
    .lte("rn_all", 5)
    .order("rn_all", { ascending: true });

  if (recentError) {
    return `Error leyendo historial reciente: ${escapeHtml(recentError.message)}`;
  }

  const g5 = player.games_l5 || 1;
  const lines: string[] = [
    `📊 <b>${escapeHtml(player.player_name)}</b> (L${player.games_l5} / L${player.games_l10} partidos)`,
    `⏱ Minutos L5: <b>${player.avg_minutes_l5}'</b> | Rating L5: <b>${player.avg_rating_l5 ?? "-"}</b>`,
    ``,
    `🎯 <b>Tiros a puerta (SOT)</b>`,
    `• Media L5: <b>${player.avg_sot_l5}</b> (L10: ${player.avg_sot_l10})`,
    `• +0.5 SOT: <b>${player.hit_1plus_sot_l5}/${g5}</b> | +1.5 SOT: <b>${player.hit_2plus_sot_l5}/${g5}</b>`,
    ``,
    `👟 <b>Tiros totales</b>`,
    `• Media L5: <b>${player.avg_shots_l5}</b> (L10: ${player.avg_shots_l10})`,
    `• +0.5 Tiros: <b>${player.hit_1plus_shot_l5}/${g5}</b> | +1.5 Tiros: <b>${player.hit_2plus_shots_l5}/${g5}</b>`,
    ``,
    `🟨 <b>Faltas</b>`,
    `• Cometidas L5: <b>${player.avg_fouls_committed_l5}</b> (L10: ${player.avg_fouls_committed_l10})`,
    `• +0.5 Faltas: <b>${player.hit_1plus_foul_l5}/${g5}</b> | +1.5 Faltas: <b>${player.hit_2plus_fouls_l5}/${g5}</b>`,
    `• Recibidas L5: <b>${player.avg_fouls_drawn_l5}</b> | G/A L5: <b>${player.goals_l5}G / ${player.assists_l5}A</b>`,
  ];

  if (recent && recent.length > 0) {
    lines.push(``, `🗓 <b>Últimos ${recent.length} partidos</b>`);
    for (const r of recent as RecentAppearanceRow[]) {
      const dateTag = r.starting_at ? r.starting_at.slice(5, 10) : "--/--";
      const role = r.is_starter ? "TIT" : "SUP";
      const matchLabel = r.fixture_name ?? "Partido";
      lines.push(
        `• <code>${dateTag}</code> ${escapeHtml(matchLabel)} (${role} ${r.minutes_played}') → <b>${r.shots_on_target}/${r.shots_total}</b> tiros | <b>${r.fouls_committed}</b> FC / ${r.fouls_drawn} FR`,
      );
    }
  }

  // Si hubo otros candidatos parecidos, mostrarlos como sugerencia
  if (!exact && matches.length > 1) {
    const others = matches
      .slice(1)
      .map((m: PlayerAverageRow) => escapeHtml(m.player_name))
      .join(", ");
    lines.push(``, `🔎 <i>Otros resultados: ${others}</i>`);
  }

  return lines.join("\n");
}