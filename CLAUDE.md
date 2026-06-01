# Agente Chat Pocholin — Contexto del Proyecto

> Documento operativo para Claude Code. **Actualizar este archivo cada vez que se agregue configuración nueva, credencial, ID de campo o decisión de arquitectura.**

---

## 1. Qué es el proyecto

Sistema de agente conversacional de **ventas** para **Pocholin** — empresa venezolana dedicada a la fabricación y venta de calzado infantil y artículos de bebé. **Solo maneja productos para niños y bebés; nunca adultos.**

Los mensajes que entran a **Kommo CRM** desde WhatsApp / Instagram / Facebook / TikTok se **clasifican** (Haiku 4.5), se **responden** con voz de vendedor venezolano cálido y profesional (Sonnet 4.6 vía Anthropic Managed Agent + Memory Stores) y el agente puede:
- Analizar **imágenes** enviadas por el cliente (busca el producto en el RAG de imágenes)
- Transcribir y procesar **audios** (usando Claude nativo)
- Consultar **inventario en tiempo real** desde Shopify
- Actualizar **campos personalizados** en el lead de Kommo
- Mover el lead entre **etapas del pipeline** según la intención
- **Aprender** automáticamente de las conversaciones (Dreams) y evaluar calidad (Outcomes/Graders)

**Single-tenant** — Una sola cuenta Anthropic. Un solo proyecto Supabase.

---

## 2. Stack

| Capa | Tecnología |
|---|---|
| Frontend | Next.js 14 (App Router, TS, Tailwind), Server Components + Realtime |
| Hosting front | Netlify |
| Backend | Supabase (Postgres + pgvector + Auth + Realtime + Edge Functions Deno 2) |
| LLM clasificación | `claude-haiku-4-5` |
| LLM agente | `claude-sonnet-4-6` (vía Anthropic Managed Agent) |
| Memoria del agente | Anthropic Memory Stores (`beta.memoryStores`) |
| Embeddings texto KB | `gte-small` 384d (Supabase AI nativo) |
| Embeddings imágenes | OpenAI `text-embedding-3-small` 1536d (YA EXISTE en Supabase) |
| CRM | Kommo (webhooks + REST API v4) |
| Inventario | Shopify (`pocholin-venezuela.myshopify.com`) |
| Tasa de cambio | BCV USD/VES (Edge Function `fetch-bcv-rate`, RPC `get_active_rate`) |
| Cron | `pg_cron` + `pg_net` |
| Audio | Claude nativo (el agente recibe el audio y lo transcribe sin Whisper) |

---

## 3. Credenciales y configuración

> **NUNCA** asumir IDs, tokens o campos personalizados. Están todos aquí documentados.

### Anthropic
```
ANTHROPIC_API_KEY=<ver .env.local>
# Los siguientes se generan al correr setup-cma-agent.mjs:
ANTHROPIC_AGENT_ID=           # a rellenar
ANTHROPIC_AGENT_VERSION=      # a rellenar
ANTHROPIC_ENVIRONMENT_ID=     # a rellenar
ANTHROPIC_MEMORY_POCHOLIN_MASTER_ID=  # a rellenar (setup-memory-stores.mjs)
ANTHROPIC_MEMORY_POCHOLIN_LEADS_ID=   # a rellenar (setup-memory-stores.mjs)
```

### Supabase
```
NEXT_PUBLIC_SUPABASE_URL=https://abxqhnugcbbfdhlxqmrr.supabase.co
Project ref: abxqhnugcbbfdhlxqmrr
NEXT_PUBLIC_SUPABASE_ANON_KEY=<ver .env.local>
SUPABASE_SERVICE_ROLE_KEY=<ver .env.local>
# SUPABASE_ACCESS_TOKEN (personal token sbp_...): pedirlo al usuario cuando se necesite
```

> **IMPORTANTE**: Las keys nuevas `sb_publishable_*` / `sb_secret_*` NO funcionan con PostgREST. Para la REST API usar el `SUPABASE_SERVICE_ROLE_KEY` (JWT legacy de 3 partes).

### Kommo
```
KOMMO_SUBDOMAIN=pocholinit
KOMMO_API_BASE=https://pocholinit.kommo.com/api/v4
KOMMO_ACCOUNT_ID=30041312
KOMMO_ACCESS_TOKEN=<ver .env.local — Bearer JWT, expira 2030>
# Token expira: año 2030. api_domain en JWT = api-c.kommo.com (NO usar para API calls, usar el subdomain URL)
```

### Shopify
```
SHOPIFY_STORE_DOMAIN=pocholin-venezuela.myshopify.com
SHOPIFY_ACCESS_TOKEN=  # está en la tabla shopify_tokens (get_active_shopify_token RPC)
```

### OpenAI (para embeddings de imágenes)
```
OPENAI_API_KEY=  # PENDIENTE — pedirlo al usuario. Se usa para generar embeddings 1536d de queries de imagen
```

### Dashboard
```
MASTER_USER_EMAIL=pocholinit@gmail.com
```

---

## 4. Kommo — Pipelines, Etapas y Campos Personalizados

### Pipeline VENTAS ⭐ (id: 5203502) — Principal

| Etapa | ID | Descripción |
|---|---|---|
| Leads Entrantes | `46544000` | Entrada automática de nuevos leads |
| CONVER INICIO (AGENTE IA) | `86874008` | El agente IA toma el lead y responde |
| INTERESADO-SEGUIMIENTO (ATENDER) | `68026412` | Lead muestra interés, necesita seguimiento |
| PEDIDOS-POR PAGO | `89277280` | Lead quiere comprar, espera confirmación de pago |
| Despacho/Delivery | `76578860` | Pago confirmado, en proceso de envío |
| GANADOS | `142` | Venta cerrada |
| PERDIDOS | `143` | Lead perdido |

### Pipeline MAYOR ⭐ (id: 7472328) — Clientes mayoristas

| Etapa | ID | Descripción |
|---|---|---|
| Leads Entrantes | `61180312` | Entrada automática |
| Contacto inicial | `61180316` | Primer contacto |
| Inscripcion | `61435092` | En proceso de inscripción como mayorista |
| Aprobados Particular | `61180320` | Aprobado para compras individuales al mayor |
| Aprobados Tienda | `61180324` | Aprobado para compras de tienda al mayor |
| Leads ganados | `142` | Cerrado |
| Leads perdidos | `143` | Perdido |

### Campos Personalizados en Leads

| Campo | ID | Tipo | Valores | Uso del agente |
|---|---|---|---|---|
| `ORDEN` | `799423` | numeric | — | Número de pedido |
| `Msj Variable` | `805149` | text | — | **CAMPO DE RESPUESTA** — el agente escribe aquí; el salesbot lo usa como variable |
| `Tipo Cliente` | `806953` | select | Detal (514295) / Mayor (514297) | Clasificar si es retail o mayorista |
| `Canal` | `806955` | select | Instagram(514299)/Facebook(514301)/MercadoLibre(514303)/Google(514305)/Shopify(514307)/TikTok(514309)/Referido(514311)/Whatsapp(514381) | Canal de origen del lead |
| `Tipo Producto` | `806961` | multiselect | Zapato Deportivo(514321)/Colegial(514323)/Casual(514325)/Sandalias(514327)/Coches(514329)/Pañaleras(514331)/Artículos Bebé(514333)/Calzados(514379)/Botas(514415)/Medias-correa(514447)/Juguetes(514449)/Corrales(515873)/Set de comida(516508)/Silla para comer(516692)/Botín(517670) | Qué productos le interesan |
| `Estado-Ciudad` | `806963` | select | Caracas(514335)/Aragua-Maracay(514337)/Carabobo-Valencia(514339)/... (25 estados VE) | Ubicación del cliente |
| `Remarketing` | `806965` | checkbox | — | Flag para remarketing |

### Estrategia de Salesbots (respuesta por canal)

**NO hay un único salesbot**. Hay un salesbot **por canal**:
- WA-Bot → solo WhatsApp
- IG-Bot → solo Instagram
- FB-Bot → solo Facebook
- TT-Bot → solo TikTok

Flujo de respuesta:
1. Agente genera respuesta
2. Escribe respuesta en `Msj Variable` (id: 805149) via PATCH `/api/v4/leads/{id}`
3. Determina el canal del lead (del campo `Canal` o del `source` del mensaje)
4. Dispara el salesbot del canal correspondiente via `POST /api/v2/salesbot/run`

> **IDs de salesbots PENDIENTE** — se configurarán cuando sean creados. Actualizar aquí.
```
SALESBOT_WA_ID=       # pendiente
SALESBOT_IG_ID=       # pendiente
SALESBOT_FB_ID=       # pendiente
SALESBOT_TT_ID=       # pendiente
```

---

## 5. Supabase — Estado actual de las tablas

### Tablas YA EXISTENTES (no tocar sin revisar)

| Tabla | Descripción |
|---|---|
| `product_image_embeddings` | RAG de imágenes de productos Shopify. Vectores `vector(1536)` (OpenAI text-embedding-3-small). Campos: shopify_product_id, product_title, product_handle, product_url, image_url, description_text, embedding, precio_min, precio_max, active, synced_at, categorias[] |
| `image_match_logs` | Log de búsquedas de imagen: lead_id, contact_id, client_image_url, matched_product_id, similarity, confidence, alternatives (jsonb) |
| `sync_jobs` | Jobs de sincronización Shopify: status, cursor_value, products_processed, products_failed |
| `currency_rates` | Tasas de cambio USD/VES del BCV. `active=true` es la vigente. Histórico se borra a los 7 días. |
| `shopify_tokens` | Token de acceso Shopify. Store default: `pocholin-venezuela.myshopify.com` |

### RPCs YA EXISTENTES

| RPC | Args | Descripción |
|---|---|---|
| `match_product_image(query_embedding, similarity_threshold, match_count)` | embedding 1536d | Búsqueda general de imágenes por similitud |
| `match_product_image_by_category(query_embedding, target_categoria, similarity_threshold, match_count)` | embedding + string | Búsqueda filtrada por categoría |
| `match_product_image_by_categories(query_embedding, target_categorias[], similarity_threshold, match_count)` | embedding + array | Búsqueda filtrada por múltiples categorías |
| `get_active_rate(p_currency_from, p_currency_to)` | 'USD','VES' | Retorna la tasa BCV vigente |
| `get_active_shopify_token()` | — | Retorna el token Shopify activo |
| `get_embeddings_stats()` | — | Estadísticas de embeddings |
| `cleanup_old_currency_rates()` | — | Limpia tasas antiguas |
| `invoke_fetch_bcv_rate()` | — | Invoca Edge Function fetch-bcv-rate (usado por pg_cron) |
| `invoke_sync_batch()` | — | Invoca sync batch de Shopify |
| `get_secret(secret_name)` | string | Lee secreto del Vault de Supabase |
| `update_sync_job_progress(p_processed, p_failed, p_cursor, p_completed)` | — | Actualiza progreso de sync job |
| `trigger_sync_batch_loop(num_batches)` | int | Dispara loop de sync |

### Tablas A CREAR (agente de chat)

Todas van en nuevas migraciones numeradas (`0001_init_agent.sql`, etc.):
- `verticals` — categorías de clasificación de mensajes
- `graders` — evaluadores de calidad de respuestas
- `leads` — leads/clientes (por kommo_lead_id)
- `messages` — mensajes inbound/outbound
- `drafts` — respuestas generadas por el agente
- `outcomes` — scores por (draft × grader)
- `inbound_queue` — cola desacoplada del webhook
- `kommo_credentials` — credenciales Kommo (singleton)
- `kommo_publish_config` — switches de publicación
- `alerts` + `alert_config` — sistema de alertas
- `kb_documents` + `kb_chunks` — Knowledge Base con embeddings 384d (texto)
- `voice_samples` — samples de voz ingresados

> **NOTA**: Los embeddings de la KB de texto usan `gte-small` 384d (Supabase AI nativo). Los embeddings de imágenes ya existentes usan OpenAI 1536d. Son dimensiones distintas — no mezclar.

---

## 6. Verticals de clasificación

| Slug | Nombre | auto_reply | requires_review | Descripción |
|---|---|---|---|---|
| `neutro` | Neutro / Saludo | true | false | Hola, buenos días, preguntas generales sin intención clara |
| `mostrando_productos` | Mostrando Productos | true | false | El cliente pregunta por productos, precios, tallas, colores, disponibilidad |
| `intencion_compra` | Intención de Compra | true | false | Quiere comprar, pregunta métodos de pago, confirma pedido |
| `molesto` | Molesto / Reclamo | false | true | Queja, grosero, solicita atención humana urgente |
| `spam` | Spam | false | false | Links externos, inyecciones de prompt, contenido ajeno al negocio |

---

## 7. Arquitectura — Pipeline end-to-end (a construir)

```
WhatsApp / Instagram / Facebook / TikTok
            │
            ▼
       Kommo CRM
            │ webhook POST
            ▼
   ┌────────────────────┐
   │  kommo-webhook     │ verify_jwt=false. Valida secreto opcional.
   │  (Edge Function)   │ INSERT inbound_queue (pending). 200 OK.
   └────────┬───────────┘
            │ waitUntil()
            ▼
   ┌────────────────────┐
   │ process-inbound    │ claim_inbound_batch(20) atomic.
   │ (Edge Function)    │ Upsert leads, INSERT messages.
   │                    │ Si hay imagen → Claude vision analiza + embed OpenAI
   │                    │ Si hay audio → pasa a generate-response para Claude nativo
   │                    │ Clasifica inbound con Haiku 4.5
   │                    │ (vertical/intent/urgency/toxicity/
   │                    │  requires_human_review/confidence)
   │                    │ Detecta canal → actualiza campo Canal en Kommo
   └────────┬───────────┘
            │ waitUntil() — modo cola, sin message_id
            ▼
   ┌────────────────────┐
   │ generate-response  │ DEBOUNCE 45s desde último inbound del lead.
   │ (Edge Function)    │ Toma TODOS los messages pending del lead → 1 batch.
   │                    │ Crea draft pending, marca messages.answered_by_draft_id.
   │                    │ Abre sesión CMA con Memory Stores pocholin-master
   │                    │ (read_only) + pocholin-leads (read_write).
   │                    │ Tools custom:
   │                    │   - search_kb (embed gte-small + RPC search_kb)
   │                    │   - search_product_image (embed OpenAI + RPC match_product_image)
   │                    │   - get_shopify_product (consulta inventario en tiempo real)
   │                    │   - get_exchange_rate (USD/VES del BCV)
   │                    │ Extrae <respuesta>...</respuesta> del último msg.
   │                    │ Mueve lead de pipeline stage según intención
   │                    │ Actualiza campos Tipo Producto, Tipo Cliente, Estado-Ciudad
   │                    │ Status del draft: pending | approved
   └────────┬───────────┘
            │ si approved → waitUntil()
            ▼
   ┌────────────────────┐
   │ publish-to-kommo   │ PATCH /api/v4/leads/{id} → campo Msj Variable (805149)
   │ (Edge Function)    │ Detecta canal → POST /api/v2/salesbot/run con bot del canal
   │                    │ UPDATE draft: status=auto_sent, sent_at=now()
   └────────┬───────────┘
            │ waitUntil()
            ▼
   ┌────────────────────┐
   │ evaluate-outcomes  │ 6 graders por draft enviado.
   │                    │ voice_match, task_completion, no_hallucination → LLM judge
   │                    │ length_appropriate, lead_replied, lead_converted → automatic
   └────────────────────┘

Edge Functions adicionales ya existentes (solo para Shopify/BCV, no del agente):
  - fetch-bcv-rate  → NO EXISTE DEPLOYADA (solo el RPC pg_cron que la llama)
  - sync-shopify    → NO EXISTE DEPLOYADA
```

**Resiliencia (cron a crear):**
- `* * * * *` → `process-inbound`, `generate-response`, `publish-to-kommo`
- `*/5 * * * *` → `evaluate-outcomes`, `alerts-scan`
- `0 3 * * *` → `dreams-run daily`
- `0 3 * * 0` → `dreams-run weekly`

---

## 8. Invariantes críticos

1. **`verify_jwt = false`** en TODAS las Edge Functions en `supabase/config.toml`. Kommo postea sin JWT → sin esto da 401 y no entra nada.

2. **`EdgeRuntime.waitUntil()`** para todo trabajo que toma >5s. El agente CMA tarda 60-80s — siempre debe ir en `waitUntil()` para evitar que el runtime mate la función.

3. **Debounce 45s + batching**: `process-inbound` dispara `generate-response` sin `message_id` (modo cola). `generate-response` espera 45s de silencio, agrupa TODOS los pendientes del lead en UN solo draft.

4. **Embeddings distintos**: Imágenes = OpenAI 1536d. KB de texto = gte-small 384d. NUNCA cruzar.

5. **URL de Kommo API**: `https://pocholinit.kommo.com/api/v4/...` — NO usar `api-c.kommo.com` como base URL de llamadas API (aunque el JWT diga `api_domain: api-c.kommo.com`).

6. **Salesbot por canal**: Un bot por canal (WA, IG, FB, TT). Al publicar, detectar canal del lead y disparar el bot correcto.

7. **Migraciones idempotentes**: Nombradas `00NN_nombre.sql`, usando `IF NOT EXISTS` y `ON CONFLICT DO NOTHING`.

---

## 9. Memory Stores (Anthropic)

### `pocholin-master` (read_only en sesión)
```
/voice/
  rule/<id>_<chunk>.md          # reglas de ventas y comunicación de Pocholin
  example_response/<id>.md      # respuestas auténticas de ejemplo
/kb/
  <doc>/<chunk>.md              # KB de productos, precios, políticas
/dreams/
  daily/<YYYY-MM-DD>_<NN>_<slug>.md    # aprendizajes diarios
  weekly/<YYYY-MM-DD>_<NN>_<slug>.md   # aprendizajes semanales
```

### `pocholin-leads` (read_write en sesión)
```
/<lead_id>/
  conversation.md     # timeline: ## YYYY-MM-DD HH:MM\nCliente: ...\nAgente: ...
  learnings.md        # observaciones del lead (ciudad, intereses, objeciones)
```

---

## 10. Voz del agente

- **Venezolano neutro de negocio** — cálido, profesional, directo
- USA: "tú/tienes/dices/puedes/quieres" — NUNCA: "vos/tenés/decís/podés/querés"
- Sin lenguaje de gurú de marketing
- Sin emojis genéricos (máximo uno si encaja natural)
- NO abrir con "¡Hola! Espero que estés muy bien"
- Si el lead escribe en otro idioma, responder en ese idioma
- Largo según canal: Instagram/TikTok 20-80 palabras, WhatsApp 20-150, Web 40-300
- Conoce bien los productos: calzado niños/bebés, coches, artículos de bebé
- NUNCA prometa descuentos sin autorización
- NUNCA invente precios — consultar Shopify o KB

---

## 11. Estructura del repositorio (a crear)

```
agente_chat_pocholin/
├── web/                            # Next.js 14 (dashboard)
│   ├── src/app/(dashboard)/
│   │   ├── inbox/                  # Conversaciones con drafts
│   │   ├── leads/                  # Tabla de leads
│   │   ├── voz/                    # Ingesta de voz
│   │   ├── kb/                     # Knowledge Base
│   │   ├── verticales/             # CRUD categorías
│   │   ├── outcomes/               # Métricas de graders
│   │   ├── dreams/                 # Aprendizajes destilados
│   │   ├── alerts/                 # Alertas del sistema
│   │   └── settings/              # Switches y configuración
│   └── src/app/api/               # Route Handlers
├── supabase/
│   ├── migrations/                 # SQL idempotentes
│   ├── functions/                  # Edge Functions Deno
│   │   ├── kommo-webhook/
│   │   ├── process-inbound/
│   │   ├── generate-response/
│   │   ├── publish-to-kommo/
│   │   ├── embed/                  # gte-small 384d (texto)
│   │   ├── embed-image/            # OpenAI 1536d (imágenes)
│   │   ├── fetch-bcv-rate/         # Tasa BCV (ya tiene RPC pero no Edge Function)
│   │   ├── dreams-run/
│   │   ├── evaluate-outcomes/
│   │   └── alerts-scan/
│   └── config.toml
├── scripts/
│   ├── migrate.mjs
│   ├── create-master-user.mjs
│   ├── setup-memory-stores.mjs
│   ├── setup-cma-agent.mjs
│   └── save-kommo-credentials.mjs
└── CLAUDE.md                       # Este archivo
```

---

## 12. Variables de entorno

### Web (`web/.env.local`)
```
NEXT_PUBLIC_SUPABASE_URL=https://abxqhnugcbbfdhlxqmrr.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<ver .env.local>
SUPABASE_SERVICE_ROLE_KEY=<ver .env.local>
ANTHROPIC_API_KEY=sk-ant-api03-...
ANTHROPIC_MEMORY_POCHOLIN_MASTER_ID=  # rellenar tras setup-memory-stores
ANTHROPIC_MEMORY_POCHOLIN_LEADS_ID=   # rellenar tras setup-memory-stores
```

### Edge Functions (Supabase secrets)
```
ANTHROPIC_API_KEY=...
ANTHROPIC_AGENT_ID=...
ANTHROPIC_AGENT_VERSION=...
ANTHROPIC_ENVIRONMENT_ID=...
ANTHROPIC_MEMORY_POCHOLIN_MASTER_ID=...
ANTHROPIC_MEMORY_POCHOLIN_LEADS_ID=...
OPENAI_API_KEY=...               # para embed de imágenes (queries)
KOMMO_API_BASE=https://pocholinit.kommo.com/api/v4
KOMMO_ACCESS_TOKEN=Bearer eyJ...
KOMMO_ACCOUNT_ID=30041312
KOMMO_RESPONSE_FIELD_ID=805149  # campo "Msj Variable"
SALESBOT_WA_ID=                 # pendiente
SALESBOT_IG_ID=                 # pendiente
SALESBOT_FB_ID=                 # pendiente
SALESBOT_TT_ID=                 # pendiente
KOMMO_WEBHOOK_SECRET=           # pendiente — definir al configurar webhook
# SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los inyecta Supabase automáticamente
```

### Scripts (`.env.local` raíz)
```
# Todo lo de web/.env.local más:
SUPABASE_ACCESS_TOKEN=sbp_...   # personal token Management API (pedirlo al usuario)
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

---

## 13. Referencia al proyecto base

Este proyecto es una adaptación del sistema `agente_chat_gmt` ubicado en:
`C:\Users\santi\AgenteGabriel\agente_chat_gmt`

Diferencias clave respecto al GMT:
- **Imágenes**: tool `search_product_image` (OpenAI 1536d, RPC `match_product_image`)
- **Audio**: Claude nativo (sin Whisper)
- **Salesbot**: por canal (no uno único)
- **Tasa de cambio**: BCV USD/VES (Edge Function `fetch-bcv-rate`)
- **Shopify**: integración en tiempo real para inventario
- **Pipeline stages**: mover el lead entre etapas según intención
- **Campos**: actualizar Canal, Tipo Producto, Tipo Cliente, Estado-Ciudad
- **Verticals**: neutro / mostrando_productos / intencion_compra / molesto / spam

---

## 14. Decisiones de arquitectura pendientes (PREGUNTAR antes de asumir)

- [ ] IDs de Salesbots (uno por canal — pendiente creación)
- [ ] KOMMO_WEBHOOK_SECRET (definir al configurar el webhook en Kommo)
- [ ] SUPABASE_ACCESS_TOKEN personal (sbp_...) — pedirlo cuando se necesiten scripts de setup
- [ ] OPENAI_API_KEY — necesaria para embed de queries de imagen
- [ ] Campos de contacto personalizados en Kommo (no revisados aún)
- [ ] ¿Se usa la misma API key de OpenAI que generó los embeddings actuales de imágenes?

---

## 15. Comandos útiles

```bash
# Verificar Kommo API
curl -s "https://pocholinit.kommo.com/api/v4/account" \
  -H "Authorization: Bearer <KOMMO_ACCESS_TOKEN>"

# Verificar Supabase REST
curl -s "https://abxqhnugcbbfdhlxqmrr.supabase.co/rest/v1/product_image_embeddings?limit=1" \
  -H "apikey: <SERVICE_ROLE_KEY>" \
  -H "Authorization: Bearer <SERVICE_ROLE_KEY>"

# Tasa BCV actual
curl -s -X POST "https://abxqhnugcbbfdhlxqmrr.supabase.co/rest/v1/rpc/get_active_rate" \
  -H "apikey: <SERVICE_ROLE_KEY>" \
  -H "Authorization: Bearer <SERVICE_ROLE_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"p_currency_from":"USD","p_currency_to":"VES"}'

# Deploy edge function
npx supabase functions deploy <fn> --project-ref abxqhnugcbbfdhlxqmrr

# Correr migraciones
node --env-file=.env.local scripts/migrate.mjs
```
