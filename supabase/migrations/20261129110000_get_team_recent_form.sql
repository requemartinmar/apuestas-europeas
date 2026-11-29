create or replace function public.get_team_recent_form(
  p_team_ids bigint[],
  p_cutoff timestamptz
)
returns table (
  team_id bigint,
  match_id bigint,
  fecha_utc timestamptz,
  result char(1)
)
language sql
stable
as $$
  with team_matches as (
    select
      p.equipo_local_id as team_id,
      p.id as match_id,
      p.fecha_utc,
      case
        when p.goles_local > p.goles_visitante then 'W'
        when p.goles_local < p.goles_visitante then 'L'
        else 'D'
      end as result
    from public.partidos p
    where p.estado = 'FINISHED'
      and p.fecha_utc < p_cutoff
      and p.equipo_local_id = any(p_team_ids)

    union all

    select
      p.equipo_visitante_id as team_id,
      p.id as match_id,
      p.fecha_utc,
      case
        when p.goles_visitante > p.goles_local then 'W'
        when p.goles_visitante < p.goles_local then 'L'
        else 'D'
      end as result
    from public.partidos p
    where p.estado = 'FINISHED'
      and p.fecha_utc < p_cutoff
      and p.equipo_visitante_id = any(p_team_ids)
  ),
  ranked as (
    select
      team_id,
      match_id,
      fecha_utc,
      result,
      row_number() over (partition by team_id order by fecha_utc desc) as rn
    from team_matches
  )
  select team_id, match_id, fecha_utc, result
  from ranked
  where rn <= 5
  order by team_id, fecha_utc desc;
$$;

grant execute on function public.get_team_recent_form(bigint[], timestamptz) to anon, authenticated;
