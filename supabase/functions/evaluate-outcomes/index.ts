// Edge Function: evaluate-outcomes
// Corre los graders sobre drafts enviados de Pocholin.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import Anthropic from "npm:@anthropic-ai/sdk@0.95.1";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY")!;

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
const anthropic = new Anthropic({ apiKey: ANTHROPIC_API_KEY });

// deno-lint-ignore no-explicit-any
type Row = any;

async function runLlmGrader(grader: Row, draft: Row): Promise<{ score: number; passed: boolean; reasoning: string }> {
  const msg = draft.messages as Row;
  const lead = msg?.leads as Row;

  const prompt = `${grader.prompt}

---
Canal: ${lead?.channel ?? "unknown"}
Vertical: ${msg?.verticals?.slug ?? "unknown"}
Mensaje del cliente: """${msg?.content ?? ""}"""
Respuesta del agente: """${draft.body ?? ""}"""
---
Devuelve solo JSON: {"score": 0.0-1.0, "reasoning": "..."}`;

  const response = await anthropic.messages.create({
    model: "claude-haiku-4-5",
    max_tokens: 256,
    messages: [{ role: "user", content: prompt }],
    output_config: {
      format: {
        type: "json_schema",
        schema: {
          type: "object",
          properties: {
            score: { type: "number" },
            reasoning: { type: "string" },
          },
          required: ["score", "reasoning"],
        },
      },
    },
  });

  const block = response.content.find((b) => b.type === "text");
  if (!block || block.type !== "text") throw new Error("no text block");
  const parsed = JSON.parse(block.text) as { score: number; reasoning: string };
  const score = Math.max(0, Math.min(1, Number(parsed.score ?? 0)));
  const passed = grader.scale === "pass_fail" ? score >= 0.5 : score >= 0.6;
  return { score, passed, reasoning: parsed.reasoning ?? "" };
}

function runAutoGrader(grader: Row, draft: Row, allMessages: Row[]): { score: number; passed: boolean; reasoning: string } {
  const msg = draft.messages as Row;
  const lead = msg?.leads as Row;
  const channel = (lead?.channel ?? msg?.source ?? "whatsapp") as string;
  const body = draft.body ?? "";
  const wordCount = body.trim().split(/\s+/).length;

  if (grader.slug === "length_appropriate") {
    let min = 20, max = 150;
    if (channel.includes("instagram") || channel.includes("tiktok")) { min = 20; max = 80; }
    else if (channel.includes("facebook")) { min = 20; max = 120; }
    const inRange = wordCount >= min && wordCount <= max;
    const overLimit = wordCount > max * 2;
    const score = overLimit ? 0 : inRange ? 1 : 0.5;
    return { score, passed: score >= 0.5, reasoning: `${wordCount} palabras. Rango: ${min}-${max}. Canal: ${channel}.` };
  }

  if (grader.slug === "lead_replied") {
    // Se calcula asíncronamente con datos reales — aquí retornamos 0 como placeholder
    return { score: 0, passed: false, reasoning: "Pendiente de evaluar (requiere tiempo de espera)." };
  }

  if (grader.slug === "lead_converted") {
    return { score: 0, passed: false, reasoning: "TODO: requiere mapeo de pipeline_status_id de Kommo." };
  }

  return { score: 0, passed: false, reasoning: "Grader automático no implementado." };
}

Deno.serve(async (req: Request) => {
  if (req.method === "GET") return new Response("evaluate-outcomes OK", { status: 200 });
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });

  let body: { draft_id?: string } = {};
  try { const text = await req.text(); if (text) body = JSON.parse(text); } catch { /* ignore */ }

  try {
    const { data: graders } = await supabase.from("graders").select("*").eq("enabled", true);
    if (!graders || graders.length === 0) {
      return new Response(JSON.stringify({ ok: true, evaluated: 0 }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    }

    const since72h = new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString();
    let draftsQuery = supabase.from("drafts")
      .select(`id, body, status, sent_at, agent_metadata, messages(content, source, classification, leads(kommo_lead_id, channel, id), verticals(slug))`)
      .in("status", ["auto_sent", "sent"])
      .gte("sent_at", since72h)
      .limit(30);

    if (body.draft_id) draftsQuery = supabase.from("drafts")
      .select(`id, body, status, sent_at, agent_metadata, messages(content, source, classification, leads(kommo_lead_id, channel, id), verticals(slug))`)
      .eq("id", body.draft_id);

    const { data: drafts } = await draftsQuery;
    if (!drafts || drafts.length === 0) {
      return new Response(JSON.stringify({ ok: true, evaluated: 0 }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    }

    let evaluated = 0;
    for (const draft of drafts) {
      for (const grader of graders) {
        const { data: existing } = await supabase.from("outcomes")
          .select("id, grader_id").eq("draft_id", draft.id).eq("grader_id", grader.id).maybeSingle();

        // lead_replied: siempre re-evaluar (mutable)
        if (existing && grader.slug !== "lead_replied") continue;

        try {
          let result: { score: number; passed: boolean; reasoning: string };

          if (grader.source === "llm_judge") {
            result = await runLlmGrader(grader, draft);
          } else {
            // Para lead_replied, verificar si hubo respuesta del lead
            if (grader.slug === "lead_replied" && draft.sent_at) {
              const msg = draft.messages as Row;
              const leadId = msg?.leads?.id;
              if (leadId) {
                const replyAfter = new Date(new Date(draft.sent_at).getTime() + 5 * 60 * 1000).toISOString();
                const replyBefore = new Date(new Date(draft.sent_at).getTime() + 24 * 60 * 60 * 1000).toISOString();
                const { data: reply } = await supabase.from("messages")
                  .select("id").eq("lead_id", leadId).eq("direction", "inbound")
                  .gte("created_at", replyAfter).lte("created_at", replyBefore).limit(1).maybeSingle();
                result = { score: reply ? 1 : 0, passed: !!reply, reasoning: reply ? "El cliente respondió." : "Sin respuesta en 24h." };
              } else {
                result = { score: 0, passed: false, reasoning: "No se pudo determinar lead_id." };
              }
            } else {
              result = runAutoGrader(grader, draft, []);
            }
          }

          await supabase.from("outcomes").upsert({
            draft_id: draft.id,
            grader_id: grader.id,
            score: result.score,
            passed: result.passed,
            reasoning: result.reasoning,
          }, { onConflict: "draft_id,grader_id" });
          evaluated++;
        } catch (err) {
          console.error(`grader ${grader.slug} draft ${draft.id}:`, err);
        }
      }
    }

    return new Response(JSON.stringify({ ok: true, evaluated, drafts: drafts.length }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("evaluate-outcomes error:", msg);
    return new Response(JSON.stringify({ ok: false, error: msg }), {
      status: 500, headers: { "content-type": "application/json" },
    });
  }
});
