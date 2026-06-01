-- =============================================================
-- 0013_generate_response_cron.sql
-- Sweep de resiliencia para generate-response cada minuto.
-- =============================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function trigger_generate_response()
returns void language plpgsql as $$
begin
  perform net.http_post(
    url := 'https://abxqhnugcbbfdhlxqmrr.supabase.co/functions/v1/generate-response',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
end;
$$;

do $$
begin
  if not exists (select 1 from cron.job where jobname = 'generate-response-sweep') then
    perform cron.schedule(
      'generate-response-sweep',
      '* * * * *',
      $cron$select trigger_generate_response();$cron$
    );
  end if;
end$$;
