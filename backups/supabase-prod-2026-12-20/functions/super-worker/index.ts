const TEAM_TYPE_MAP: Record<number, string> = {
  34: "corners",
  42: "shots_total",
  86: "shots_on_target",
  41: "shots_off_target",
  58: "shots_blocked",
  56: "fouls_committed",
  84: "yellow_cards",
  83: "red_cards",
  45: "possession",
};

interface SportmonksTeamStat {
  type_id?: number;
  participant_id?: number;
  location?: "home" | "away";
  data?: {
    value?: number | null;
  };
}

function normalizeTeamStats(fixtureId: number, stats: SportmonksTeamStat[]) {
  const byTeam = new Map<number, Record<string, unknown>>();

  for (const s of stats) {
    const teamId = Number(s.participant_id);
    const field = s.type_id !== undefined ? TEAM_TYPE_MAP[Number(s.type_id)] : undefined;
    if (!teamId || !field) continue;

    if (!byTeam.has(teamId)) {
      byTeam.set(teamId, {
        fixture_id: fixtureId,
        team_id: teamId,
        location: s.location ?? "home",
        corners: 0,
        shots_total: 0,
        shots_on_target: 0,
        shots_off_target: 0,
        shots_blocked: 0,
        fouls_committed: 0,
        yellow_cards: 0,
        red_cards: 0,
        possession: null,
        updated_at: new Date().toISOString(),
      });
    }

    const row = byTeam.get(teamId)!;
    const val = s.data?.value;
    if (val !== undefined && val !== null) {
      row[field] = Number(val);
    }
  }

  return Array.from(byTeam.values());
}