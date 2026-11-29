create or replace function public.get_historical_model_inputs(
  p_league_codes text[],
  p_teams text[],
  p_before_date date
)
returns jsonb
language sql
stable
as $$
  with league_recent as (
    select
      h.league_code,
      h.home_goals,
      h.away_goals,
      row_number() over (partition by h.league_code order by h.match_date desc) as rn
    from public.historical_matches h
    where h.league_code = any(p_league_codes)
      and h.match_date < p_before_date
  ),
  baselines as (
    select
      league_code,
      coalesce(avg(home_goals)::numeric, 1.45) as home_avg,
      coalesce(avg(away_goals)::numeric, 1.20) as away_avg,
      count(*)::int as sample_count
    from league_recent
    where rn <= 1500
    group by league_code
  ),
  team_rows as (
    select
      t.team_name,
      h.league_code,
      h.match_date,
      h.home_team,
      h.away_team,
      h.home_goals,
      h.away_goals,
      h.home_shots,
      h.away_shots,
      h.home_shots_on_target,
      h.away_shots_on_target,
      h.home_corners,
      h.away_corners,
      h.home_yellow,
      h.away_yellow,
      h.home_red,
      h.away_red,
      row_number() over (partition by h.league_code, t.team_name order by h.match_date desc) as rn
    from unnest(p_teams) as t(team_name)
    join public.historical_matches h
      on h.league_code = any(p_league_codes)
     and h.match_date < p_before_date
     and (h.home_team = t.team_name or h.away_team = t.team_name)
  ),
  dedup_matches as (
    select distinct on (league_code, match_date, home_team, away_team)
      league_code,
      match_date,
      home_team,
      away_team,
      home_goals,
      away_goals,
      home_shots,
      away_shots,
      home_shots_on_target,
      away_shots_on_target,
      home_corners,
      away_corners,
      home_yellow,
      away_yellow,
      home_red,
      away_red
    from team_rows
    where rn <= 15
    order by league_code, match_date desc, home_team, away_team
  )
  select jsonb_build_object(
    'baselines', coalesce((select jsonb_agg(b) from baselines b), '[]'::jsonb),
    'matches', coalesce((select jsonb_agg(m order by m.match_date desc) from dedup_matches m), '[]'::jsonb)
  );
$$;

grant execute on function public.get_historical_model_inputs(text[], text[], date) to anon, authenticated;
