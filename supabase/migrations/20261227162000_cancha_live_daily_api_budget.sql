-- Hard daily budget for SportScore calls. Count every outbound request attempt.
create table if not exists public.cancha_live_api_usage (
  usage_date date primary key,
  request_count integer not null default 0 check (request_count >= 0),
  updated_at timestamptz not null default now()
);

alter table public.cancha_live_api_usage enable row level security;
revoke all on table public.cancha_live_api_usage from public, anon, authenticated;
grant select, insert, update on table public.cancha_live_api_usage to service_role;

create or replace function public.cancha_live_reserve_api_request(p_daily_limit integer default 5000)
returns boolean
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_day date := (now() at time zone 'utc')::date;
  v_count integer;
begin
  if p_daily_limit < 1 or p_daily_limit > 5000 then
    raise exception 'Límite diario fuera del rango permitido';
  end if;

  insert into public.cancha_live_api_usage (usage_date, request_count)
  values (v_day, 0)
  on conflict (usage_date) do nothing;

  update public.cancha_live_api_usage
  set request_count = request_count + 1,
      updated_at = now()
  where usage_date = v_day
    and request_count < p_daily_limit
  returning request_count into v_count;

  return v_count is not null;
end;
$$;

revoke all on function public.cancha_live_reserve_api_request(integer) from public, anon, authenticated;
grant execute on function public.cancha_live_reserve_api_request(integer) to service_role;
