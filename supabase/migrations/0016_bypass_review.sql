-- =============================================================
-- 0016_bypass_review.sql
-- bypass_review=true + publishing_enabled=true → publica todo sin review.
-- =============================================================

alter table kommo_publish_config
  add column if not exists bypass_review boolean not null default false;
