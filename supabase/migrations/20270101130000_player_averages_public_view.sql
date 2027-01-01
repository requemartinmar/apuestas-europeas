-- Expose only the player-average fields required by the public CANCHA dashboard.
-- The view joins the existing team name internally so the browser does not need
-- direct SELECT access to public.teams.
create or replace view public.v_player_averages_public
with (security_invoker = false)
as
select
  v.player_id,
  v.player_name,
  v.current_team_id,
  t.name as team_name,
  v.games_l5,
  v.avg_minutes_l5,
  v.avg_shots_l5,
  v.avg_sot_l5,
  v.hit_1plus_shot_l5,
  v.hit_2plus_shots_l5,
  v.hit_1plus_sot_l5,
  v.hit_2plus_sot_l5,
  v.avg_fouls_committed_l5,
  v.hit_1plus_foul_l5,
  v.hit_2plus_fouls_l5,
  v.avg_yellow_cards_l5,
  v.yellow_cards_l5,
  v.red_cards_l5,
  v.total_cards_l5,
  v.hit_1plus_card_l5,
  v.goals_l5,
  v.assists_l5,
  v.last_match_at
from public.v_player_averages v
left join public.teams t on t.team_id = v.current_team_id;

revoke all on table public.v_player_averages_public from public;
grant select on table public.v_player_averages_public to anon, authenticated;
