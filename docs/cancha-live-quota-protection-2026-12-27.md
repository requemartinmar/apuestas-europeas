# Protección de cuota de PARTIDOS EN JUEGO (27-12-2026)

## Diseño

- SportScore se consulta exclusivamente desde el sincronizador programado de Supabase.
- El endpoint `cancha-live` y el botón de Telegram leen el estado guardado en `public.partidos`; las lecturas de usuarios no generan peticiones al proveedor.
- La web consulta el endpoint compartido y etiqueta los datos como desactualizados si la última sincronización disponible supera 15 minutos.
- Los resultados de hoy y los partidos jugados en Telegram son consultas de solo lectura.
- El cron continúa cada 5 minutos.
- La sincronización consulta filas de la temporada 2026/27 dentro de una ventana móvil de 18 horas anteriores y 12 posteriores.
- Se permiten como máximo 8 consultas de detalle por ejecución; cada partido tiene una espera mínima de 15 minutos entre intentos. Los partidos finalizados pendientes de archivo tienen prioridad.
- Los detalles finales se guardan como fuente secundaria pendiente de verificación oficial y no se insertan en `historical_matches`.

## Presupuesto estimado

En el peor caso previsto de tres fechas UTC con filas activas:
- Fixtures: 3 fechas × 2 estados × 288 ejecuciones/día = 1.728 peticiones/día.
- Detalles: 8 × 288 ejecuciones/día = 2.304 peticiones/día.
- Total estimado: 4.032 peticiones/día, más detalles finales puntuales.

Es una estimación conservadora, no una garantía del proveedor. Debe revisarse con el contador real de respuestas de `pg_net`. La interfaz no consulta SportScore por usuario.

## Timeouts pg_net

Los detalles del proveedor usan 15 segundos para tolerar respuestas lentas. La llamada de cron a la Edge Function usa 120 segundos porque la sincronización completa puede tardar más de 5 segundos. El trabajo sigue programado cada 5 minutos.

```sql
create or replace function public.cancha_live_request_fixtures_status(p_date date, p_status text)
returns bigint language plpgsql security definer
set search_path to 'public','net','pg_catalog'
as $$
begin
  if p_status not in ('live','finished') then
    raise exception 'Estado SportScore no permitido';
  end if;
  return net.http_get(
    url := 'https://sportscore.com/api/v1/fixtures/?sport=football&date=' || p_date::text || '&status=' || p_status || '&limit=200',
    headers := jsonb_build_object('User-Agent','Mozilla/5.0','Accept','application/json','Referer','https://sportscore.com/','Origin','https://sportscore.com'),
    timeout_milliseconds := 15000
  );
end;
$$;

create or replace function public.cancha_live_request_match(p_match_id text)
returns bigint language plpgsql security definer
set search_path to 'public','net','pg_catalog'
as $$
begin
  if p_match_id !~ '^[a-zA-Z0-9]{10,24}$' then
    raise exception 'ID de partido no válido';
  end if;
  return net.http_get(
    url := 'https://sportscore.com/api/v1/match/?sport=football&id=' || p_match_id,
    headers := jsonb_build_object('User-Agent','Mozilla/5.0','Accept','application/json','Referer','https://sportscore.com/','Origin','https://sportscore.com'),
    timeout_milliseconds := 15000
  );
end;
$$;

create or replace function public.cancha_live_cron_sync()
returns bigint language plpgsql security definer
set search_path to 'public','net','vault','pg_catalog'
as $$
declare
  v_secret text;
begin
  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name = 'quant_cron_secret';
  if v_secret is null or length(v_secret) = 0 then
    raise exception 'Falta el secreto de sincronización CANCHA';
  end if;
  return net.http_get(
    url := 'https://ieqwkcznmbvewtavbpbn.supabase.co/functions/v1/cancha-live/sync',
    headers := jsonb_build_object('x-cron-secret', v_secret),
    timeout_milliseconds := 120000
  );
end;
$$;
```

## Verificación

- GitHub Actions #129: pruebas y comprobaciones de tipos correctas.
- `cancha-live` desplegada como v11; GET comprobado con HTTP 200 y solo lectura de Supabase.
- `quant-telegram` desplegada como v241; el botón de partidos en juego y las vistas de resultados usan datos guardados.
- Cron `cancha-live-final-sync` conserva la frecuencia `*/5 * * * *`.
- Backup: `backup/pre-live-quota-20261227`.
