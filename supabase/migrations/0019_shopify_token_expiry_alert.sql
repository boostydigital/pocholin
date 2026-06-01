-- =============================================================
-- 0019_shopify_token_expiry_alert.sql
-- Alerta automática 15 días antes del vencimiento del token Shopify.
-- El token atkn_ de custom app NO se puede rotar vía API — requiere
-- acción manual en Shopify Admin. Esta función avisa con tiempo.
-- =============================================================

-- Función que revisa si hay token próximo a vencer (dentro de 16 días)
-- y crea una alerta si no existe una activa para ese token.
create or replace function check_shopify_token_expiry()
returns void language plpgsql security definer as $$
declare
  v_token record;
  v_days_left int;
  v_title text;
  v_desc text;
begin
  for v_token in
    select id, store_domain, expires_at
    from shopify_tokens
    where active = true
      and expires_at is not null
      and expires_at <= now() + interval '16 days'
  loop
    v_days_left := extract(day from (v_token.expires_at - now()))::int;

    -- No crear alerta duplicada si ya existe una sin reconocer para este token
    if exists (
      select 1 from alerts
      where kind = 'shopify_token_expiring'
        and acknowledged_at is null
        and (metadata->>'shopify_token_id')::text = v_token.id::text
    ) then
      continue;
    end if;

    if v_days_left <= 0 then
      v_title := '⛔ Token Shopify VENCIDO — ' || v_token.store_domain;
      v_desc  := 'El token de Shopify ha vencido. El agente no puede consultar inventario. Ve a Shopify Admin → Apps → N8N_Automatizacion → "Token de automatización de la app" → Crear token y actualiza shopify_tokens.';
    else
      v_title := '⚠️ Token Shopify vence en ' || v_days_left || ' días — ' || v_token.store_domain;
      v_desc  := 'Ve a Shopify Admin → Apps → N8N_Automatizacion → "Token de automatización de la app" → Crear token (atkn_...) y actualiza la tabla shopify_tokens y el secret SHOPIFY_ACCESS_TOKEN en Supabase. El token actual vence el ' || to_char(v_token.expires_at, 'DD/MM/YYYY') || '.';
    end if;

    insert into alerts (kind, severity, title, description, metadata)
    values (
      'shopify_token_expiring',
      case when v_days_left <= 3 then 'critical' when v_days_left <= 7 then 'warning' else 'info' end,
      v_title,
      v_desc,
      jsonb_build_object(
        'shopify_token_id', v_token.id,
        'store_domain', v_token.store_domain,
        'expires_at', v_token.expires_at,
        'days_left', v_days_left
      )
    );
  end loop;
end;
$$;

-- Cron diario a las 08:00 UTC para revisar vencimiento
do $$
begin
  if not exists (select 1 from cron.job where jobname = 'shopify-token-expiry-check') then
    perform cron.schedule(
      'shopify-token-expiry-check',
      '0 8 * * *',
      $cron$select check_shopify_token_expiry();$cron$
    );
  end if;
end$$;

-- Agregar 'shopify_token_expiring' a los tipos de webhook de alertas
update alert_config
set webhook_kinds = array_append(webhook_kinds, 'shopify_token_expiring')
where is_active = true
  and not ('shopify_token_expiring' = any(webhook_kinds));
