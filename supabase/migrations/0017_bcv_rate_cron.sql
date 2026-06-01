-- =============================================================
-- 0017_bcv_rate_cron.sql
-- Schedule para fetch-bcv-rate: actualiza la tasa USD/VES del BCV
-- una vez al día a las 9 AM (cuando el BCV publica la tasa).
-- La tabla currency_rates ya existe en Supabase con el RAG de imágenes.
-- =============================================================

create or replace function trigger_fetch_bcv_rate()
returns void language plpgsql as $$
begin
  perform net.http_post(
    url := 'https://abxqhnugcbbfdhlxqmrr.supabase.co/functions/v1/fetch-bcv-rate',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
end;
$$;

do $$
begin
  if not exists (select 1 from cron.job where jobname = 'fetch-bcv-rate-daily') then
    perform cron.schedule(
      'fetch-bcv-rate-daily',
      '0 13 * * *',
      $cron$select trigger_fetch_bcv_rate();$cron$
    );
  end if;
end$$;
