create table if not exists public.rate_limit_buckets (
  bucket text primary key,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count >= 0),
  updated_at timestamptz not null default now()
);

alter table public.rate_limit_buckets enable row level security;
revoke all on table public.rate_limit_buckets from public, anon, authenticated, service_role;

create or replace function public.consume_rate_limit(
  p_bucket text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
  v_started timestamptz;
begin
  if p_bucket is null or length(trim(p_bucket)) = 0
     or p_limit is null or p_limit < 1
     or p_window_seconds is null or p_window_seconds < 1 then
    return false;
  end if;

  insert into public.rate_limit_buckets(bucket, window_started_at, request_count, updated_at)
  values (p_bucket, now(), 1, now())
  on conflict (bucket) do update
    set window_started_at = case
          when now() >= public.rate_limit_buckets.window_started_at
               + make_interval(secs => p_window_seconds)
          then now()
          else public.rate_limit_buckets.window_started_at
        end,
        request_count = case
          when now() >= public.rate_limit_buckets.window_started_at
               + make_interval(secs => p_window_seconds)
          then 1
          else public.rate_limit_buckets.request_count + 1
        end,
        updated_at = now()
  returning request_count, window_started_at into v_count, v_started;

  return v_count <= p_limit;
end;
$$;

revoke all on function public.consume_rate_limit(text, integer, integer) from public;
revoke all on function public.consume_rate_limit(text, integer, integer) from anon;
revoke all on function public.consume_rate_limit(text, integer, integer) from authenticated;
grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;
