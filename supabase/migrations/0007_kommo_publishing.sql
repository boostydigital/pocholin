-- =============================================================
-- 0007_kommo_publishing.sql
-- Configuración de publicación a Kommo (campo + salesbot por canal).
-- Pocholin: un salesbot por canal (WA, IG, FB, TT).
-- Campo respuesta: "Msj Variable" (id: 805149)
-- =============================================================

create table if not exists kommo_publish_config (
  id uuid primary key default gen_random_uuid(),
  -- Campo custom donde se escribe la respuesta (salesbot lo lee como variable)
  -- Pocholin: campo "Msj Variable" id=805149
  response_custom_field_id bigint default 805149,
  -- Salesbots por canal (pendientes de configurar)
  salesbot_wa_id bigint,    -- WhatsApp salesbot ID
  salesbot_ig_id bigint,    -- Instagram salesbot ID
  salesbot_fb_id bigint,    -- Facebook salesbot ID
  salesbot_tt_id bigint,    -- TikTok salesbot ID
  -- Master switch: si false, generamos drafts pero NO publicamos (shadow mode)
  publishing_enabled boolean not null default false,
  -- Modo de respuesta automática
  auto_reply_mode text not null default 'auto'
    check (auto_reply_mode in ('auto','review_only')),
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists kommo_publish_config_updated_at on kommo_publish_config;
create trigger kommo_publish_config_updated_at before update on kommo_publish_config
  for each row execute function set_updated_at();

create unique index if not exists kommo_publish_config_one_active
  on kommo_publish_config(is_active)
  where is_active = true;

alter table kommo_publish_config enable row level security;
drop policy if exists authenticated_all on kommo_publish_config;
create policy authenticated_all on kommo_publish_config
  for all to authenticated using (true) with check (true);

-- Seed singleton (shadow mode por defecto — validar antes de publicar)
insert into kommo_publish_config (response_custom_field_id, publishing_enabled, auto_reply_mode, is_active)
select 805149, false, 'auto', true
where not exists (select 1 from kommo_publish_config where is_active = true);

-- Función trigger publish-to-kommo
create or replace function trigger_publish_to_kommo()
returns void language plpgsql as $$
begin
  perform net.http_post(
    url := 'https://abxqhnugcbbfdhlxqmrr.supabase.co/functions/v1/publish-to-kommo',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
end;
$$;

-- Schedule: sweep cada 1 minuto
do $$
begin
  if not exists (select 1 from cron.job where jobname = 'publish-to-kommo-sweep') then
    perform cron.schedule(
      'publish-to-kommo-sweep',
      '* * * * *',
      $cron$select trigger_publish_to_kommo();$cron$
    );
  end if;
end$$;
