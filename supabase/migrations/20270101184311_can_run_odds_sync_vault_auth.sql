create or replace function public.can_run_odds_sync(p_secret text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select coalesce(
    p_secret = (
      select decrypted_secret
      from vault.decrypted_secrets
      where name = 'sync_function_secret'
      limit 1
    ),
    false
  );
$$;

revoke all on function public.can_run_odds_sync(text) from public;
revoke all on function public.can_run_odds_sync(text) from anon;
revoke all on function public.can_run_odds_sync(text) from authenticated;
grant execute on function public.can_run_odds_sync(text) to service_role;
