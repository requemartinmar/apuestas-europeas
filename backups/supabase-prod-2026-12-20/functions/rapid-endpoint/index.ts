export async function getTopPlayersReport(
  supabase: SupabaseClient,
  metric: "sot" | "fouls",
): Promise<string> {
  const orderCol = metric === "sot" ? "avg_sot_l5" : "avg_fouls_committed_l5";
  const title = metric === "sot"
    ? "🎯 <b>Top Tiros a Puerta (L5, mín. 2 PJ)</b>"
    : "🟨 <b>Top Faltas Cometidas (L5, mín. 2 PJ)</b>";

  const { data, error } = await supabase
    .from("v_player_averages")
    .select("player_name, games_l5, avg_minutes_l5, avg_sot_l5, hit_1plus_sot_l5, avg_fouls_committed_l5, hit_1plus_foul_l5")
    .gte("games_l5", 2)
    .order(orderCol, { ascending: false })
    .limit(10);

  if (error || !data?.length) {
    return "No hay suficientes datos todavía para generar el ranking.";
  }

  const rows = data.map((p, idx) => {
    const statText = metric === "sot"
      ? `<b>${p.avg_sot_l5}</b> SOT (${p.hit_1plus_sot_l5}/${p.games_l5} +0.5)`
      : `<b>${p.avg_fouls_committed_l5}</b> FC (${p.hit_1plus_foul_l5}/${p.games_l5} +0.5)`;
    return `${idx + 1}. ${escapeHtml(p.player_name)} (${p.avg_minutes_l5}') → ${statText}`;
  });

  return [title, "", ...rows].join("\n");
}