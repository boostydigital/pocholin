-- =============================================================
-- 0004_memory_items.sql
-- Espejo local de los Memory Stores de Anthropic (para FTS local).
-- Las Memory Stores reales viven en Anthropic; esta tabla es un espejo
-- para búsqueda rápida desde el dashboard y para auditoría.
-- =============================================================

create table if not exists memory_items (
  id uuid primary key default gen_random_uuid(),
  store_name text not null,       -- 'pocholin-master' | 'pocholin-leads'
  lead_id uuid references leads(id) on delete cascade,  -- null en master
  source_kind text,               -- 'voice_rule' | 'dream' | 'kb' | 'conversation'
  source_id uuid,
  content text not null,
  content_tsv tsvector generated always as (to_tsvector('spanish', content)) stored,
  metadata jsonb not null default '{}'::jsonb,
  anthropic_memory_id text,
  created_at timestamptz not null default now()
);

create index if not exists memory_items_store_lead_idx
  on memory_items(store_name, lead_id);
create index if not exists memory_items_source_idx
  on memory_items(source_kind, source_id);
create index if not exists memory_items_content_fts_idx
  on memory_items using gin (content_tsv);
create index if not exists memory_items_content_trgm_idx
  on memory_items using gin (content gin_trgm_ops);

alter table memory_items enable row level security;
drop policy if exists authenticated_all on memory_items;
create policy authenticated_all on memory_items
  for all to authenticated using (true) with check (true);

-- RPC: búsqueda FTS + trigram sobre memory_items
create or replace function search_memory(
  p_store_name text,
  p_lead_id uuid,
  p_query text,
  p_limit int default 10
)
returns table(id uuid, content text, metadata jsonb, rank real)
language sql stable as $$
  select
    m.id,
    m.content,
    m.metadata,
    (
      ts_rank(m.content_tsv, plainto_tsquery('spanish', p_query)) * 0.6
      + similarity(m.content, p_query) * 0.4
    )::real as rank
  from memory_items m
  where m.store_name = p_store_name
    and (p_lead_id is null or m.lead_id = p_lead_id)
  order by rank desc
  limit p_limit;
$$;
