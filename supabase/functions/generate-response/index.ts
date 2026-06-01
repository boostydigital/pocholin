// Edge Function: generate-response
// Orquesta sesión CMA para responder mensajes de Pocholin (calzado infantil, Venezuela).
//
// Diferencias vs GMT:
// - Memory stores: pocholin-master (read-only), pocholin-leads (read-write)
// - Tools: search_kb, search_product_image (imágenes 1536d OpenAI), get_exchange_rate
// - Maneja imágenes (attachment_urls en mensajes) pasándolas a Claude como vision
// - Actualiza campos Kommo: Tipo Producto, Estado-Ciudad según la conversación
// - Mueve lead entre stages del pipeline según la intención

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import Anthropic from "npm:@anthropic-ai/sdk@0.95.1";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY")!;
const AGENT_ID = Deno.env.get("ANTHROPIC_AGENT_ID")!;
const ENVIRONMENT_ID = Deno.env.get("ANTHROPIC_ENVIRONMENT_ID")!;
const MEMSTORE_MASTER = Deno.env.get("ANTHROPIC_MEMORY_POCHOLIN_MASTER_ID")!;
const MEMSTORE_LEADS = Deno.env.get("ANTHROPIC_MEMORY_POCHOLIN_LEADS_ID")!;

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
const anthropic = new Anthropic({ apiKey: ANTHROPIC_API_KEY });

// ---- Tool: search_kb (texto, 384d gte-small) ----
async function runSearchKb(input: { query: string; limit?: number }) {
  const embedRes = await fetch(`${SUPABASE_URL}/functions/v1/embed`, {
    method: "POST",
    headers: { Authorization: `Bearer ${SERVICE_ROLE}`, "Content-Type": "application/json" },
    body: JSON.stringify({ inputs: [input.query] }),
  });
  if (!embedRes.ok) throw new Error(`embed: ${embedRes.status} ${await embedRes.text()}`);
  const { embeddings } = (await embedRes.json()) as { embeddings: number[][] };

  const { data, error } = await supabase.rpc("search_kb", {
    p_query_embedding: embeddings[0],
    p_query_text: input.query,
    p_limit: Math.min(input.limit ?? 5, 12),
    p_min_similarity: 0.15,
  });
  if (error) throw new Error(`search_kb: ${error.message}`);

  const rows = (data ?? []) as Array<{ document_title: string; content: string; similarity: number }>;
  if (rows.length === 0) return "Sin resultados en KB para ese query.";
  return rows.map((r, i) => `### ${i + 1}. [${r.document_title}] (similitud ${r.similarity.toFixed(2)})\n${r.content.trim()}`).join("\n\n---\n\n");
}

// ---- Tool: search_product_image (Claude Vision + FTS, sin OpenAI) ----
// Si el query es una URL de imagen → llama embed-image (Claude Vision) para describir
// Si el query es texto → busca directamente con FTS
async function runSearchProductImage(input: { query: string; limit?: number; categoria?: string; image_url?: string }) {
  let searchQuery = input.query;

  // Si hay URL de imagen, usar Claude Vision para obtener descripción
  if (input.image_url) {
    const visionRes = await fetch(`${SUPABASE_URL}/functions/v1/embed-image`, {
      method: "POST",
      headers: { Authorization: `Bearer ${SERVICE_ROLE}`, "Content-Type": "application/json" },
      body: JSON.stringify({ image_url: input.image_url, context: input.query }),
    });
    if (visionRes.ok) {
      const visionData = (await visionRes.json()) as { search_query?: string; description?: string };
      searchQuery = visionData.search_query ?? visionData.description ?? input.query;
    }
  }

  // Búsqueda FTS + trigram en product_image_embeddings (sin OpenAI)
  const { data, error } = await supabase.rpc("search_product_by_text", {
    p_query: searchQuery,
    p_categoria: input.categoria ?? null,
    p_limit: Math.min(input.limit ?? 4, 8),
  });

  if (error) throw new Error(`search_product_by_text: ${error.message}`);
  const rows = (data ?? []) as Array<{
    product_title: string; product_url: string; image_url: string;
    description_text: string; precio_min: number; precio_max: number;
    relevance: number; categorias: string[];
  }>;

  if (rows.length === 0) return `No encontré productos similares para "${searchQuery}" en el catálogo de Pocholin. Intenta con otra descripción o pregúntale al cliente más detalles.`;

  // Get current exchange rate for VES prices
  let vesRate = 0;
  try {
    const { data: rateData } = await supabase.rpc("get_active_rate", { p_currency_from: "USD", p_currency_to: "VES" });
    vesRate = Number(rateData) || 0;
  } catch { /* ignore */ }

  return rows.map((r, i) => {
    const priceUsd = r.precio_min === r.precio_max
      ? `$${r.precio_min}`
      : `$${r.precio_min} - $${r.precio_max}`;
    const priceVes = vesRate > 0
      ? ` (Bs ${(r.precio_min * vesRate).toLocaleString("es-VE", { maximumFractionDigits: 0 })} - ${(r.precio_max * vesRate).toLocaleString("es-VE", { maximumFractionDigits: 0 })})`
      : "";
    return `### ${i + 1}. ${r.product_title}\n- Precio: ${priceUsd}${priceVes}\n- Categorías: ${(r.categorias ?? []).join(", ")}\n- Imagen: ${r.image_url}\n- Ver más: ${r.product_url}`;
  }).join("\n\n---\n\n");
}

// ---- Tool: get_exchange_rate ----
async function runGetExchangeRate() {
  const { data, error } = await supabase.rpc("get_active_rate", { p_currency_from: "USD", p_currency_to: "VES" });
  if (error) throw new Error(`get_rate: ${error.message}`);
  const rate = Number(data);
  if (!rate) return "No hay tasa BCV disponible en este momento.";
  return `Tasa BCV actual: 1 USD = ${rate.toLocaleString("es-VE")} Bs (VES). Fuente: BCV. Actualizado hoy.`;
}

const DEBOUNCE_MS = 45 * 1000;
const MAX_BATCH = 15;
const STALE_MS = 3 * 60 * 1000;

const MSG_SELECT =
  "id, lead_id, content, source, vertical_id, classification, requires_human_review, attachment_urls, attachment_type, created_at, verticals(slug, auto_reply, requires_review)";

// deno-lint-ignore no-explicit-any
type MsgRow = any;

async function reclaimStaleDrafts(msgIds: string[]): Promise<Set<string>> {
  if (msgIds.length === 0) return new Set();
  const { data: existing } = await supabase
    .from("drafts")
    .select("id, message_id, status, agent_metadata, created_at")
    .in("message_id", msgIds);
  const now = Date.now();
  const blocked = new Set<string>();
  const stale: string[] = [];
  for (const d of existing ?? []) {
    const meta = (d.agent_metadata ?? {}) as Record<string, unknown>;
    if (d.status === "pending" && meta.generating === true && now - new Date(d.created_at as string).getTime() > STALE_MS) {
      stale.push(d.id as string);
    } else {
      blocked.add(d.message_id as string);
    }
  }
  if (stale.length > 0) await supabase.from("drafts").delete().in("id", stale);
  return blocked;
}

type Batch = {
  leadId: string;
  messages: MsgRow[];
  vertical: { slug: string; auto_reply: boolean; requires_review: boolean };
};

async function pickLeadBatch(messageId?: string, bypass = false): Promise<Batch | null> {
  if (messageId) {
    const { data: m, error } = await supabase.from("messages").select(MSG_SELECT).eq("id", messageId).single();
    if (error) throw new Error(`message ${messageId}: ${error.message}`);
    const { data: pend } = await supabase.from("messages").select(MSG_SELECT)
      .eq("lead_id", m.lead_id).eq("direction", "inbound")
      .not("vertical_id", "is", null).is("answered_by_draft_id", null)
      .order("created_at", { ascending: true });
    let msgs = (pend ?? []) as MsgRow[];
    if (!msgs.find((x: MsgRow) => x.id === m.id)) {
      msgs = [...msgs, m].sort((a: MsgRow, b: MsgRow) => +new Date(a.created_at) - +new Date(b.created_at));
    }
    const blocked = await reclaimStaleDrafts(msgs.map((x: MsgRow) => x.id));
    msgs = msgs.filter((x: MsgRow) => !blocked.has(x.id));
    if (msgs.length === 0) return null;
    const latest = msgs[msgs.length - 1];
    if (!latest.verticals) return null;
    return { leadId: m.lead_id, messages: msgs.slice(-MAX_BATCH), vertical: latest.verticals };
  }

  let q = supabase.from("messages").select(MSG_SELECT)
    .eq("direction", "inbound").not("vertical_id", "is", null).is("answered_by_draft_id", null);
  if (!bypass) q = q.eq("requires_human_review", false);
  const { data, error } = await q.order("created_at", { ascending: true }).limit(200);
  if (error) throw new Error(`pick: ${error.message}`);
  if (!data || data.length === 0) return null;

  const blocked = await reclaimStaleDrafts(data.map((m: MsgRow) => m.id));
  const candidates = (data as MsgRow[]).filter((m: MsgRow) => !blocked.has(m.id));
  if (candidates.length === 0) return null;

  const byLead = new Map<string, MsgRow[]>();
  for (const m of candidates) {
    if (!byLead.has(m.lead_id)) byLead.set(m.lead_id, []);
    byLead.get(m.lead_id)!.push(m);
  }
  const leadsOrdered = [...byLead.entries()].sort(
    (a, b) => +new Date(a[1][0].created_at) - +new Date(b[1][0].created_at)
  );

  const now = Date.now();
  for (const [leadId, msgs] of leadsOrdered) {
    const { data: lastIn } = await supabase.from("messages").select("created_at")
      .eq("lead_id", leadId).eq("direction", "inbound")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    const lastTs = lastIn ? new Date(lastIn.created_at as string).getTime() : 0;
    if (now - lastTs < DEBOUNCE_MS) continue;
    const latest = msgs[msgs.length - 1];
    if (!latest.verticals) continue;
    return { leadId, messages: msgs.slice(-MAX_BATCH), vertical: latest.verticals };
  }
  return null;
}

async function getLead(leadId: string) {
  const { data, error } = await supabase.from("leads")
    .select("id, kommo_lead_id, display_name, channel").eq("id", leadId).single();
  if (error) throw new Error(`lead ${leadId}: ${error.message}`);
  return data;
}

function buildContext(opts: {
  lead: { id: string; display_name: string | null; channel: string | null };
  messages: Array<{ content: string; created_at: string; attachment_urls?: string[]; attachment_type?: string }>;
  verticalSlug: string;
  channel: string | null;
  classification: Record<string, unknown> | null;
}) {
  const cls = opts.classification ?? {};
  const multi = opts.messages.length > 1;
  const hasImages = opts.messages.some((m) => (m.attachment_urls ?? []).length > 0);

  const block = multi
    ? opts.messages.map((m, i) => {
        const attNote = (m.attachment_urls ?? []).length > 0
          ? ` [${m.attachment_type ?? "attachment"}: ${(m.attachment_urls ?? []).join(", ")}]`
          : "";
        return `(${i + 1}) [${new Date(m.created_at).toISOString().slice(11, 16)}] ${m.content}${attNote}`;
      }).join("\n")
    : (() => {
        const m = opts.messages[0];
        const attNote = (m?.attachment_urls ?? []).length > 0
          ? ` [${m?.attachment_type ?? "attachment"}: ${(m?.attachment_urls ?? []).join(", ")}]`
          : "";
        return `${m?.content ?? ""}${attNote}`;
      })();

  const header = multi
    ? `[MENSAJES DEL LEAD — ${opts.messages.length} mensajes, trátalos como UNA sola conversación]`
    : "[MENSAJE DEL LEAD]";

  const imageInstructions = hasImages
    ? `\n\nNOTA: El lead envió imágenes. Usa la tool search_product_image con una descripción del producto que parece estar buscando. Si las URLs de imagen son accesibles públicamente, puedes verlas directamente. De lo contrario, infiere del contexto.`
    : "";

  return `[CONTEXTO]
lead_id: ${opts.lead.id}
lead_name: ${opts.lead.display_name ?? "(desconocido)"}
vertical: ${opts.verticalSlug}
channel: ${opts.channel ?? "unknown"}
intent: ${cls.intent ?? "?"}
urgency: ${cls.urgency ?? "?"}
toxicity: ${cls.toxicity ?? "?"}
confidence: ${cls.confidence ?? "?"}
classifier_reasoning: ${cls.reasoning ?? "?"}

${header}
"""
${block}
"""
${imageInstructions}

Procede según tu system prompt: lee /mnt/memory/pocholin-master/voice/ y /mnt/memory/pocholin-master/dreams/, lee la memoria del lead si existe, usa las tools para responder, redacta la respuesta en voz venezolana de ventas, actualiza /mnt/memory/pocholin-leads/${opts.lead.id}/.

Tu MENSAJE FINAL debe ser el texto que va al cliente. Sin preámbulos. Usa el tag <respuesta>...</respuesta>.`;
}

type Outcome = { responseText: string; toolCalls: number; durationMs: number; sessionId: string };

async function runAgent(opts: { leadId: string; contextMessage: string }): Promise<Outcome> {
  const start = Date.now();

  const session = await anthropic.beta.sessions.create({
    agent: AGENT_ID,
    environment_id: ENVIRONMENT_ID,
    title: `pocholin ${opts.leadId.slice(0, 8)} ${new Date().toISOString()}`,
    resources: [
      {
        type: "memory_store",
        memory_store_id: MEMSTORE_MASTER,
        access: "read_only",
        instructions: "Voz de Pocholin (reglas, ejemplos de chats de ventas) en /voice/. KB de productos, precios y políticas en /kb/. Aprendizajes en /dreams/. Lee antes de responder.",
      },
      {
        type: "memory_store",
        memory_store_id: MEMSTORE_LEADS,
        access: "read_write",
        instructions: `Memoria por lead. Lead actual: ${opts.leadId}. Lee /${opts.leadId}/conversation.md y /${opts.leadId}/learnings.md si existen. Después de responder, escribe el turno nuevo a conversation.md.`,
      },
    ],
  });

  const [, , stream] = await Promise.all([
    Promise.resolve(),
    Promise.resolve(),
    anthropic.beta.sessions.events.stream(session.id),
  ]);

  await anthropic.beta.sessions.events.send(session.id, {
    events: [{ type: "user.message", content: [{ type: "text", text: opts.contextMessage }] }],
  });

  let responseText = "";
  let toolCalls = 0;

  for await (const event of stream) {
    // deno-lint-ignore no-explicit-any
    const ev = event as any;
    if (ev.type === "agent.message") {
      responseText = "";
      for (const block of ev.content ?? []) {
        if (block.type === "text") responseText += block.text;
      }
    } else if (ev.type === "agent.custom_tool_use") {
      toolCalls++;
      try {
        let result: string;
        if (ev.name === "search_kb") result = await runSearchKb(ev.input ?? {});
        else if (ev.name === "search_product_image") result = await runSearchProductImage(ev.input ?? {});
        else if (ev.name === "get_exchange_rate") result = await runGetExchangeRate();
        else result = `Tool desconocida: ${ev.name}`;

        await anthropic.beta.sessions.events.send(session.id, {
          events: [{
            type: "user.custom_tool_result",
            custom_tool_use_id: ev.id,
            content: [{ type: "text", text: result }],
          }],
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await anthropic.beta.sessions.events.send(session.id, {
          events: [{
            type: "user.custom_tool_result",
            custom_tool_use_id: ev.id,
            content: [{ type: "text", text: `ERROR: ${msg}` }],
            is_error: true,
          }],
        });
      }
    } else if (ev.type === "session.status_idle") {
      if (ev.stop_reason?.type !== "requires_action") break;
    } else if (ev.type === "session.status_terminated") {
      break;
    } else if (ev.type === "session.error") {
      throw new Error(ev.error?.message ?? "session error");
    }
  }

  const match = responseText.match(/<respuesta>([\s\S]*?)<\/respuesta>/i);
  const clean = (match ? match[1] : responseText).trim();

  return { responseText: clean, toolCalls, durationMs: Date.now() - start, sessionId: session.id };
}

Deno.serve(async (req: Request) => {
  if (req.method === "GET") return new Response("generate-response OK", { status: 200 });
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });

  let body: { message_id?: string; force_review?: boolean } = {};
  try { const text = await req.text(); if (text) body = JSON.parse(text); } catch { /* ignore */ }
  const forceReview = body.force_review === true;

  const { data: cfg } = await supabase.from("kommo_publish_config")
    .select("agent_enabled, bypass_review, publishing_enabled").eq("is_active", true).maybeSingle();

  if (cfg && cfg.agent_enabled === false) {
    return new Response(JSON.stringify({ ok: true, picked: null, skipped: "agent disabled" }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  }

  const bypass = !forceReview && cfg?.bypass_review === true && cfg?.publishing_enabled === true;
  const batch = await pickLeadBatch(body.message_id, bypass);

  if (!batch) {
    return new Response(JSON.stringify({ ok: true, picked: null }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  }

  const vertical = batch.vertical;
  const batchMsgs = batch.messages as MsgRow[];
  const latestMsg = batchMsgs[batchMsgs.length - 1];
  const batchIds = batchMsgs.map((m: MsgRow) => m.id as string);

  const { data: draft, error: draftErr } = await supabase.from("drafts").insert({
    message_id: latestMsg.id,
    body: "",
    status: "pending",
    agent_metadata: { generating: true, batch_size: batchMsgs.length },
  }).select("id").single();

  if (draftErr || !draft) {
    return new Response(JSON.stringify({ ok: false, error: `draft insert: ${draftErr?.message}` }), {
      status: 500, headers: { "content-type": "application/json" },
    });
  }

  await supabase.from("messages").update({ answered_by_draft_id: draft.id }).in("id", batchIds);

  const slowWork = (async () => {
    try {
      const lead = await getLead(batch.leadId);
      const contextMessage = buildContext({
        lead,
        messages: batchMsgs.map((m: MsgRow) => ({
          content: m.content as string,
          created_at: m.created_at as string,
          attachment_urls: m.attachment_urls as string[] ?? [],
          attachment_type: m.attachment_type as string ?? "text",
        })),
        verticalSlug: vertical.slug,
        channel: latestMsg.source,
        classification: latestMsg.classification as Record<string, unknown> | null,
      });

      const outcome = await runAgent({ leadId: batch.leadId, contextMessage });
      if (!outcome.responseText) throw new Error("agente devolvió respuesta vacía");

      const status = forceReview ? "pending"
        : bypass ? "approved"
        : vertical.auto_reply && !vertical.requires_review ? "approved"
        : "pending";

      await supabase.from("drafts").update({
        body: outcome.responseText,
        status,
        agent_metadata: {
          session_id: outcome.sessionId,
          tool_calls: outcome.toolCalls,
          duration_ms: outcome.durationMs,
          model: "claude-sonnet-4-6",
          vertical: vertical.slug,
          batch_size: batchMsgs.length,
        },
      }).eq("id", draft.id);

      if (status === "approved") {
        try {
          await fetch(`${SUPABASE_URL}/functions/v1/publish-to-kommo`, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
          });
        } catch (e) { console.warn("publish-to-kommo failed:", e); }
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      await supabase.from("drafts").update({ status: "failed", agent_metadata: { error: errMsg } }).eq("id", draft.id);
      console.error("generate-response slowWork failed:", errMsg);
    }
  })();

  // @ts-ignore
  if (typeof EdgeRuntime !== "undefined" && EdgeRuntime.waitUntil) {
    // @ts-ignore
    EdgeRuntime.waitUntil(slowWork);
  } else {
    await slowWork;
  }

  return new Response(JSON.stringify({
    ok: true, draft_id: draft.id, message_id: latestMsg.id, batch_size: batchMsgs.length, accepted: true,
  }), { status: 202, headers: { "content-type": "application/json" } });
});
