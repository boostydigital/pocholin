-- =============================================================
-- 0018_product_image_fts.sql
-- Índices FTS + trigram sobre product_image_embeddings para
-- búsqueda de productos por texto (Claude Vision → FTS, sin OpenAI).
-- =============================================================

-- FTS español sobre description_text
create index if not exists product_image_embeddings_fts_idx
  on product_image_embeddings using gin (to_tsvector('spanish', coalesce(description_text, '')));

-- Trigram sobre product_title para fuzzy matching
create index if not exists product_image_embeddings_title_trgm_idx
  on product_image_embeddings using gin (product_title gin_trgm_ops);

-- RPC: búsqueda híbrida FTS + trigram + filtro por categoría
create or replace function search_product_by_text(
  p_query text,
  p_categoria text default null,
  p_limit int default 5
)
returns table (
  shopify_product_id text,
  product_title text,
  product_url text,
  image_url text,
  description_text text,
  precio_min numeric,
  precio_max numeric,
  categorias text[],
  relevance real
) language sql stable as $$
  select
    e.shopify_product_id,
    e.product_title,
    e.product_url,
    e.image_url,
    e.description_text,
    e.precio_min,
    e.precio_max,
    e.categorias,
    (
      ts_rank(to_tsvector('spanish', coalesce(e.description_text, '')), plainto_tsquery('spanish', p_query)) * 0.6
      + similarity(e.product_title, p_query) * 0.4
    )::real as relevance
  from product_image_embeddings e
  where e.active = true
    and (
      p_categoria is null
      or p_categoria = any(e.categorias)
    )
    and (
      to_tsvector('spanish', coalesce(e.description_text, '')) @@ plainto_tsquery('spanish', p_query)
      or similarity(e.product_title, p_query) > 0.1
      or e.description_text ilike '%' || p_query || '%'
    )
  order by relevance desc
  limit p_limit;
$$;
