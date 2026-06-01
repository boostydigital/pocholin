// Edge Function: dreams-run
// Destila aprendizajes de las conversaciones de Pocholin y los escribe
// en pocholin-master/dreams/ como archivos .md para que el agente los lea.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import Anthropic from "npm:@anthropic-ai/sdk@0.95.1";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY")!;
const MEMSTORE_MASTER = Deno.env.get("ANTHROPIC_MEMORY_POCHOLIN_MASTER_ID")!;

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
const anthropic = new Anthropic({ apiKey: ANTHROPIC_API_KEY });

type Period = "daily" | "weekly";

async function getConversations(period: Period) {
  const hours = period === "daily" ? 24 : 168;
  const since = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();

  const { data: drafts, error } = await supabase
    .from("drafts")
    .select(`
      id, body, status, created_at, agent_metadata,
      messages(content, direction, source, classification, created_at,
        leads(display_name, channel),
        verticals(slug, name)
      )
    `)
    .in("status", ["auto_sent", "sent", "approved"])
    .gte("created_at", since)
    .limit(100);

  if (error) throw new Error(`drafts: ${error.message}`);
  return drafts ?? [];
}

async function writeMemoryFile(path: string, content: string) {
  const res = await anthropic.beta.memoryStores.memories.create(MEMSTORE_MASTER, {
    path,
    content,
    content_type: "text/markdown",
  });
  return res;
}

Deno.serve(async (req: Request) => {
  if (req.method === "GET") return new Response("dreams-run OK", { status: 200 });
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });

  let body: { period?: string } = {};
  try { const text = await req.text(); if (text) body = JSON.parse(text); } catch { /* ignore */ }
  const period = (body.period === "weekly" ? "weekly" : "daily") as Period;

  try {
    const convos = await getConversations(period);
    if (convos.length === 0) {
      return new Response(JSON.stringify({ ok: true, learnings: 0, reason: "no conversations" }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    }

    // Anonimizar leads
    const leadNames = new Map<string, string>();
    let leadCounter = 0;
    const anonConvos = convos.map((d) => {
      // deno-lint-ignore no-explicit-any
      const msg = d.messages as any;
      const leadName = msg?.leads?.display_name ?? "desconocido";
      if (!leadNames.has(leadName)) { leadNames.set(leadName, `Lead#${++leadCounter}`); }
      const anonName = leadNames.get(leadName);
      return {
        vertical: msg?.verticals?.slug ?? "unknown",
        channel: msg?.leads?.channel ?? msg?.source ?? "unknown",
        inbound: msg?.content ?? "",
        outbound: d.body ?? "",
        classification: msg?.classification ?? {},
        anon_lead: anonName,
      };
    });

    const systemPrompt = `Eres el analista de conversaciones de Pocholin (empresa venezolana de calzado infantil).
Analiza las conversaciones del período y extrae aprendizajes concretos para mejorar el agente de ventas.

Categorías de aprendizajes:
- objection_pattern: objeción recurrente del cliente y cómo responderla mejor
- voice_rule: regla de tono, vocabulario o estilo que se debe seguir o evitar
- factual_gap: pregunta frecuente cuya respuesta no está en la KB (necesita ser documentada)
- successful_phrasing: frase o estructura que funcionó bien para avanzar la venta
- anti_pattern: algo que el agente hizo y que NO debe repetir

Devuelve un JSON con:
{
  "learnings": [
    {
      "title": "Título breve del aprendizaje",
      "category": "objection_pattern|voice_rule|factual_gap|successful_phrasing|anti_pattern",
      "vertical": "neutro|mostrando_productos|intencion_compra|molesto|spam|general",
      "content": "Descripción detallada del aprendizaje y cómo aplicarlo",
      "evidence": "Cita o descripción del caso que lo evidencia (anonimizado)"
    }
  ]
}

Solo incluye aprendizajes concretos y accionables. Máximo 8 por período.`;

    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-6",
      max_tokens: 4096,
      system: systemPrompt,
      messages: [{
        role: "user",
        content: `Período: ${period}\nConversaciones (${convos.length}):\n\n${JSON.stringify(anonConvos, null, 2)}`,
      }],
      output_config: {
        format: {
          type: "json_schema",
          schema: {
            type: "object",
            properties: {
              learnings: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    title: { type: "string" },
                    category: { type: "string", enum: ["objection_pattern", "voice_rule", "factual_gap", "successful_phrasing", "anti_pattern"] },
                    vertical: { type: "string" },
                    content: { type: "string" },
                    evidence: { type: "string" },
                  },
                  required: ["title", "category", "vertical", "content", "evidence"],
                },
              },
            },
            required: ["learnings"],
          },
        },
      },
    });

    const block = response.content.find((b) => b.type === "text");
    if (!block || block.type !== "text") throw new Error("dreams: no text block");
    const { learnings } = JSON.parse(block.text) as { learnings: Array<{ title: string; category: string; vertical: string; content: string; evidence: string }> };

    const today = new Date().toISOString().slice(0, 10);
    let written = 0;

    for (let i = 0; i < learnings.length; i++) {
      const l = learnings[i];
      const slug = l.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);
      const nn = String(i + 1).padStart(2, "0");
      const path = `/dreams/${period}/${today}_${nn}_${slug}.md`;
      const content = `---
category: ${l.category}
vertical: ${l.vertical}
period: ${period}
date: ${today}
title: "${l.title}"
---

# ${l.title}

${l.content}

**Evidencia:** ${l.evidence}
`;
      await writeMemoryFile(path, content);
      written++;
    }

    return new Response(JSON.stringify({ ok: true, period, learnings: written }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("dreams-run error:", msg);
    return new Response(JSON.stringify({ ok: false, error: msg }), {
      status: 500, headers: { "content-type": "application/json" },
    });
  }
});
