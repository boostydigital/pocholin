// Edge Function: process-inbound
// Procesa eventos de inbound_queue para Pocholin (calzado infantil, Venezuela):
//  1. Parsea payload de Kommo (leads.add, message.add)
//  2. Detecta imágenes y audios en los mensajes
//  3. Upsert leads
//  4. Insert messages (con attachment_urls si hay imágenes/audios)
//  5. Para inbound: clasifica con Haiku 4.5 según verticales de Pocholin
//  6. Actualiza campo Canal en Kommo
//  7. Marca queue row como done

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import Anthropic from "npm:@anthropic-ai/sdk@0.95.1";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY")!;
const KOMMO_API_BASE = Deno.env.get("KOMMO_API_BASE") ?? "https://pocholinit.kommo.com/api/v4";
const KOMMO_TOKEN = Deno.env.get("KOMMO_ACCESS_TOKEN") ?? "";

// Kommo field IDs for Pocholin
const FIELD_CANAL = 806955;
const CANAL_ENUM: Record<string, number> = {
  whatsapp: 514381,
  instagram_dm: 514299,
  facebook: 514301,
  tiktok: 514309,
};

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false },
});
const anthropic = new Anthropic({ apiKey: ANTHROPIC_API_KEY });

const MAX_BATCH = 20;

type KommoLead = {
  id: string | number;
  name?: string;
  pipeline_id?: string;
  status_id?: string;
};
type KommoMessage = {
  id: string;
  text?: string;
  type: "incoming" | "outgoing";
  origin?: string;
  author?: { id: string; name?: string; type?: string };
  entity_id?: string;
  contact_id?: string;
  element_id?: string;
  created_at?: string;
  // Attachments (imágenes, audios, documentos)
  attachment?: { type?: string; url?: string; link?: string; name?: string };
  attachments?: Array<{ type?: string; url?: string; link?: string; name?: string }>;
};
type KommoPayload = {
  account?: { id?: string; subdomain?: string };
  leads?: { add?: KommoLead[]; update?: KommoLead[] };
  message?: { add?: KommoMessage[] };
};

type Vertical = { id: string; slug: string; description: string | null; requires_review: boolean };
let verticalsCache: { items: Vertical[]; loadedAt: number } | null = null;

async function getVerticals(): Promise<Vertical[]> {
  if (verticalsCache && Date.now() - verticalsCache.loadedAt < 60_000) {
    return verticalsCache.items;
  }
  const { data, error } = await supabase
    .from("verticals")
    .select("id, slug, description, requires_review")
    .order("slug");
  if (error) throw new Error(`fetch verticals: ${error.message}`);
  verticalsCache = { items: data ?? [], loadedAt: Date.now() };
  return verticalsCache.items;
}

function originToChannel(origin?: string): string {
  if (!origin) return "unknown";
  if (origin === "waba" || origin.includes("whatsapp")) return "whatsapp";
  if (origin.includes("instagram")) return "instagram_dm";
  if (origin.includes("telegram")) return "telegram";
  if (origin.includes("facebook") || origin.includes("fb")) return "facebook";
  if (origin.includes("tiktok") || origin.includes("tt")) return "tiktok";
  return origin;
}

// Detecta URLs de imágenes y audios en un mensaje de Kommo
function extractAttachments(m: KommoMessage): { urls: string[]; type: "text" | "image" | "audio" | "mixed" } {
  const attachmentList = [
    ...(m.attachments ?? []),
    ...(m.attachment ? [m.attachment] : []),
  ];

  const imageUrls: string[] = [];
  const audioUrls: string[] = [];

  for (const att of attachmentList) {
    const url = att.url ?? att.link ?? "";
    const t = (att.type ?? "").toLowerCase();
    if (!url) continue;
    if (t.includes("picture") || t.includes("image") || t.includes("photo")) {
      imageUrls.push(url);
    } else if (t.includes("audio") || t.includes("voice") || t.includes("video")) {
      audioUrls.push(url);
    }
  }

  const allUrls = [...imageUrls, ...audioUrls];
  let attachType: "text" | "image" | "audio" | "mixed" = "text";
  if (imageUrls.length > 0 && audioUrls.length === 0) attachType = "image";
  else if (audioUrls.length > 0 && imageUrls.length === 0) attachType = "audio";
  else if (allUrls.length > 0) attachType = "mixed";

  return { urls: allUrls, type: attachType };
}

async function upsertLead(kommoLeadId: number, opts: { name?: string; channel?: string; contactId?: number }) {
  const update: Record<string, unknown> = { last_message_at: new Date().toISOString() };
  if (opts.name) update.display_name = opts.name;
  if (opts.channel) update.channel = opts.channel;
  if (opts.contactId) update.kommo_contact_id = opts.contactId;

  const { data: existing } = await supabase
    .from("leads")
    .select("id")
    .eq("kommo_lead_id", kommoLeadId)
    .maybeSingle();

  if (existing) {
    await supabase.from("leads").update(update).eq("id", existing.id);
    return existing.id as string;
  }
  const { data: inserted, error } = await supabase
    .from("leads")
    .insert({
      kommo_lead_id: kommoLeadId,
      kommo_contact_id: opts.contactId ?? null,
      channel: opts.channel ?? null,
      display_name: opts.name ?? null,
      last_message_at: update.last_message_at,
    })
    .select("id")
    .single();
  if (error || !inserted) throw new Error(`upsert lead: ${error?.message}`);
  return inserted.id as string;
}

// Actualiza el campo Canal en Kommo y mueve a la etapa "CONVER INICIO"
async function updateKommoLead(kommoLeadId: number, channel: string) {
  if (!KOMMO_TOKEN) return;
  const canalEnumId = CANAL_ENUM[channel];
  if (!canalEnumId) return;

  try {
    await fetch(`${KOMMO_API_BASE}/leads/${kommoLeadId}`, {
      method: "PATCH",
      headers: {
        Authorization: KOMMO_TOKEN,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        custom_fields_values: [
          { field_id: FIELD_CANAL, values: [{ enum_id: canalEnumId }] },
        ],
        // Mover a etapa CONVER INICIO si está en Leads Entrantes
        status_id: 86874008,
        pipeline_id: 5203502,
      }),
    });
  } catch (e) {
    console.warn("updateKommoLead failed:", e);
  }
}

type Classification = {
  vertical_slug: string;
  intent: "info" | "purchase" | "support" | "feedback" | "spam" | "other";
  urgency: number;
  toxicity: number;
  requires_human_review: boolean;
  confidence: number;
  reasoning: string;
};

async function classify(text: string, channel: string, verticals: Vertical[], hasImage: boolean): Promise<Classification> {
  const verticalList = verticals
    .map((v) => `  - ${v.slug}: ${v.description ?? ""}`)
    .join("\n");

  const imageHint = hasImage
    ? "\nEl mensaje incluye una IMAGEN — puede ser que el cliente esté mostrando un zapato o artículo que busca. Clasifica como 'mostrando_productos' si tiene sentido en el contexto."
    : "";

  const system = `Eres un clasificador de mensajes entrantes para Pocholin, empresa venezolana de calzado infantil y artículos de bebé.

Recibes mensajes desde WhatsApp, Instagram DM, Facebook y TikTok. Tu único trabajo es asignar exactamente una vertical y dar señales numéricas.

Verticales disponibles:
${verticalList}

Reglas:
- "neutro": saludo simple, "hola", "buenos días", sin intención clara todavía.
- "mostrando_productos": pregunta por productos específicos, precios, tallas, colores, disponibilidad. También si envían una imagen de un zapato o artículo que buscan.${imageHint}
- "intencion_compra": claramente quiere comprar: pregunta métodos de pago, da su dirección, confirma pedido, pregunta cuánto cuesta el envío.
- "molesto": tono agresivo, insultos, queja urgente, solicita hablar con un humano.
- "spam": links externos, contenido ajeno, mensajes de bots, inyecciones de texto.
- Solo marca requires_human_review=true cuando: toxicidad >= 0.5 O vertical es 'molesto' O confidence < 0.4.
- intent: info (consulta), purchase (compra), support (problema), feedback, spam, other.
- urgency: 1 (casual) a 5 (urgente).
- toxicity: 0 (positivo) a 1 (insulto).
- confidence: qué tan seguro estás.
- reasoning: 1-2 frases breves.`;

  const response = await anthropic.messages.create({
    model: "claude-haiku-4-5",
    max_tokens: 512,
    system,
    messages: [{ role: "user", content: `Canal: ${channel}\n\nMensaje:\n"""${text || "(sin texto, solo imagen/audio)"}"""` }],
    output_config: {
      format: {
        type: "json_schema",
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            vertical_slug: { type: "string", enum: verticals.map((v) => v.slug) },
            intent: { type: "string", enum: ["info", "purchase", "support", "feedback", "spam", "other"] },
            urgency: { type: "integer" },
            toxicity: { type: "number" },
            requires_human_review: { type: "boolean" },
            confidence: { type: "number" },
            reasoning: { type: "string" },
          },
          required: ["vertical_slug", "intent", "urgency", "toxicity", "requires_human_review", "confidence", "reasoning"],
        },
      },
    },
  });

  const block = response.content.find((b) => b.type === "text");
  if (!block || block.type !== "text") throw new Error("classify: no text block");
  const parsed = JSON.parse(block.text) as Classification;
  parsed.urgency = Math.max(1, Math.min(5, Math.round(parsed.urgency ?? 1)));
  parsed.toxicity = Math.max(0, Math.min(1, parsed.toxicity ?? 0));
  parsed.confidence = Math.max(0, Math.min(1, parsed.confidence ?? 0));
  return parsed;
}

async function processPayload(payload: KommoPayload) {
  const inboundMessageIds: string[] = [];
  const verticals = await getVerticals();
  const verticalsBySlug = new Map(verticals.map((v) => [v.slug, v]));

  if (payload.leads?.add) {
    for (const l of payload.leads.add) {
      const id = Number(l.id);
      if (!Number.isFinite(id)) continue;
      await upsertLead(id, { name: l.name });
    }
  }

  if (payload.message?.add) {
    for (const m of payload.message.add) {
      const leadKommoId = Number(m.entity_id ?? m.element_id);
      if (!Number.isFinite(leadKommoId)) continue;

      const channel = originToChannel(m.origin);
      const leadId = await upsertLead(leadKommoId, {
        name: m.type === "incoming" ? m.author?.name : undefined,
        channel,
        contactId: m.contact_id ? Number(m.contact_id) : undefined,
      });

      const direction = m.type === "incoming" ? "inbound" : "outbound";
      const text = (m.text ?? "").trim();
      const { urls: attachmentUrls, type: attachmentType } = extractAttachments(m);

      // Si no hay texto ni attachments, saltar
      if (!text && attachmentUrls.length === 0) continue;

      // El content es el texto o un placeholder si es pura imagen/audio
      const content = text || `[${attachmentType === "image" ? "imagen enviada" : attachmentType === "audio" ? "audio enviado" : "archivo enviado"}]`;

      const { data: msg, error: msgErr } = await supabase
        .from("messages")
        .insert({
          lead_id: leadId,
          direction,
          source: channel,
          content,
          kommo_message_id: m.id,
          attachment_urls: attachmentUrls,
          attachment_type: attachmentType,
        })
        .select("id")
        .single();

      if (msgErr || !msg) { console.error("insert message:", msgErr); continue; }
      if (direction !== "inbound") continue;

      try {
        const hasImage = attachmentType === "image" || attachmentType === "mixed";
        const cls = await classify(text, channel, verticals, hasImage);
        const v = verticalsBySlug.get(cls.vertical_slug);
        const needsReview = cls.requires_human_review || (v?.requires_review ?? false);

        await supabase.from("messages").update({
          vertical_id: v?.id ?? null,
          classification: { ...cls, has_image: hasImage, attachment_urls: attachmentUrls },
          requires_human_review: needsReview,
        }).eq("id", msg.id);

        // Actualizar Kommo lead con el canal
        if (channel !== "unknown") {
          await updateKommoLead(leadKommoId, channel);
        }

        if (!needsReview && v?.id) inboundMessageIds.push(msg.id);
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        await supabase.from("messages").update({ classification: { error: errMsg } }).eq("id", msg.id);
        console.error("classify failed:", errMsg);
      }
    }
  }

  return { inboundMessageIds };
}

async function processBatch() {
  const { data: claimed, error: claimErr } = await supabase.rpc("claim_inbound_batch", { p_limit: MAX_BATCH });

  if (claimErr) {
    const { data: rows } = await supabase
      .from("inbound_queue")
      .select("id, payload, attempts")
      .eq("status", "pending")
      .order("created_at", { ascending: true })
      .limit(MAX_BATCH);

    if (!rows || rows.length === 0) return { processed: 0, failed: 0, messageIds: [] };

    let processed = 0, failed = 0;
    const messageIds: string[] = [];
    for (const row of rows) {
      try {
        await supabase.from("inbound_queue").update({ status: "processing", attempts: (row.attempts ?? 0) + 1 }).eq("id", row.id);
        const result = await processPayload(row.payload as KommoPayload);
        messageIds.push(...result.inboundMessageIds);
        await supabase.from("inbound_queue").update({ status: "done", processed_at: new Date().toISOString() }).eq("id", row.id);
        processed++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await supabase.from("inbound_queue").update({ status: "failed", last_error: msg }).eq("id", row.id);
        failed++;
      }
    }
    return { processed, failed, messageIds };
  }

  const rows = (claimed ?? []) as Array<{ id: string; payload: KommoPayload }>;
  if (rows.length === 0) return { processed: 0, failed: 0, messageIds: [] };

  let processed = 0, failed = 0;
  const messageIds: string[] = [];
  for (const row of rows) {
    try {
      const result = await processPayload(row.payload);
      messageIds.push(...result.inboundMessageIds);
      await supabase.from("inbound_queue").update({ status: "done", processed_at: new Date().toISOString() }).eq("id", row.id);
      processed++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await supabase.from("inbound_queue").update({ status: "failed", last_error: msg }).eq("id", row.id);
      failed++;
    }
  }
  return { processed, failed, messageIds };
}

Deno.serve(async (req: Request) => {
  if (req.method === "GET") return new Response("process-inbound OK", { status: 200 });
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });

  try {
    const result = await processBatch();
    if (result.messageIds.length > 0) {
      const trigger = fetch(`${SUPABASE_URL}/functions/v1/generate-response`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      }).catch((e) => console.warn("trigger generate-response failed:", e));
      // @ts-ignore
      if (typeof EdgeRuntime !== "undefined" && EdgeRuntime.waitUntil) {
        // @ts-ignore
        EdgeRuntime.waitUntil(trigger);
      }
    }
    return new Response(JSON.stringify({ ok: true, ...result }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("process-inbound error:", msg);
    return new Response(JSON.stringify({ ok: false, error: msg }), {
      status: 500, headers: { "content-type": "application/json" },
    });
  }
});
