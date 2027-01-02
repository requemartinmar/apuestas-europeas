do $$
declare
  v_job_id bigint;
  v_command text := $cmd$
    select net.http_post(
      url := 'https://ieqwkcznmbvewtavbpbn.supabase.co/functions/v1/capture-odds-cron',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-sync-secret', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'sync_function_secret'
          limit 1
        )
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 150000
    );
  $cmd$;
begin
  select jobid into v_job_id
  from cron.job
  where jobname = 'cancha-odds-capture'
  limit 1;

  if v_job_id is not null then
    perform cron.unschedule(v_job_id);
  end if;

  perform cron.schedule(
    'cancha-odds-capture',
    '5 6,14,22 * * *',
    v_command
  );
end;
$$;
