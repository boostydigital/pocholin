-- =============================================================
-- 0015_agent_enabled.sql
-- Kill switch: agent_enabled=false → no genera nada.
-- =============================================================

alter table kommo_publish_config
  add column if not exists agent_enabled boolean not null default true;
