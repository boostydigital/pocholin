// Edge Function: publish-to-kommo
// Publica drafts aprobados a Kommo para Pocholin.
// Diferencia vs GMT: un salesbot por canal (WA, IG, FB, TT).
//
// Flujo:
//   1. PATCH /api/v4/leads/{id} → escribe respuesta en campo "Msj Variable" (805149)
//   2. Detecta canal del lead → dispara el salesbot correspondiente
//   3. Si publishing_enabled=false → shadow mode (no publica)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const KOMMO_API_BASE = Deno.env.get("KOMMO_API_BASE") ?? "https://pocholinit.kommo.com/api/v4";
const KOMMO_TOKEN = Deno.env.get("KOMMO_ACCESS_TOKEN")!;

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

type KommoConfig = {
  id: string;
  response_custom_field_id: number | null;
  salesbot_wa_id: number | null;
  salesbot_ig_id: number | null;
  salesbot_fb_id: number | null;
  salesbot_tt_id: number | null;
  publishing_enabled: boolean;
};

async function getConfig(): Promise<KommoConfig | null> {
  const { data, error } = await supabase.from("kommo_publish_config")
    .select("id, response_custom_field_id, salesbot_wa_id, salesbot_ig_id, salesbot_fb_id, salesbot_tt_id, publishing_enabled")
    .eq("is_active", true).limit(1).maybeSingle();
  if (error) throw new Error(`config: ${error.message}`);
  return data;
}

function getSalesbotForChannel(channel: string, cfg: KommoConfig): number | null {
  if (channel.includes("whatsapp") || channel === "whatsapp") return cfg.salesbot_wa_id;
  if (channel.includes("instagram")) return cfg.salesbot_ig_id;
  if (channel.includes("facebook") || channel === "facebook") return cfg.salesbot_fb_id;
  if (channel.includes("tiktok")) return cfg.salesbot_tt_id;
  // Fallback: WhatsApp es el canal principal
  return cfg.salesbot_wa_id;
}

async function patchLeadField(kommoLeadId: number, fieldId: number, value: string) {
  const url = `${KOMMO_API_BASE}/leads/${kommoLeadId}`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: { Authorization: KOMMO_TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify({
      custom_fields_values: [{ field_id: fieldId, values: [{ value }] }],
    }),
  });
  if (!res.ok) throw new Error(`patch lead: ${res.status} ${await res.text()}`);
}

async function runSalesbot(botId: number, kommoLeadId: number) {
  const url = `${KOMMO_API_BASE.replace("/api/v4", "")}/api/v2/salesbot/run`;
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: KOMMO_TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify([{ bot_id: botId, entity_id: kommoLeadId, entity_type: 2 }]),
  });
  if (!res.ok) throw new Error(`run salesbot: ${res.status} ${await res.text()}`);
}

async function pickPending(limit = 10) {
  const { data, error } = await supabase.from("drafts")
    .select("id, message_id, body, status, messages(lead_id, source, leads(kommo_lead_id, channel))")
    .eq("status", "approved").is("sent_at", null)
    .order("created_at", { ascending: true }).limit(limit);
  if (error) throw new Error(`pick drafts: ${error.message}`);
  return data ?? [];
}

Deno.serve(async (req: Request) => {
  if (req.method === "GET") return new Response("publish-to-kommo OK", { status: 200 });
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });

  try {
    const config = await getConfig();
    if (!config) {
      return new Response(JSON.stringify({ ok: true, skipped: "no config" }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    }
    if (!config.publishing_enabled) {
      return new Response(JSON.stringify({ ok: true, skipped: "publishing disabled (shadow mode)" }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    }

    const pending = await pickPending();
    if (pending.length === 0) {
      return new Response(JSON.stringify({ ok: true, published: 0 }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    }

    let published = 0, failed = 0;
    const errors: Array<{ draft_id: string; error: string }> = [];

    for (const d of pending) {
      try {
        // deno-lint-ignore no-explicit-any
        const msg = d.messages as any;
        const lead = msg?.leads;
        const kommoLeadId = lead?.kommo_lead_id;
        if (!kommoLeadId) throw new Error("kommo_lead_id missing");
        if (!config.response_custom_field_id) throw new Error("response_custom_field_id no configurado");

        // Detectar canal del lead
        const channel = (lead?.channel ?? msg?.source ?? "whatsapp") as string;
        const botId = getSalesbotForChannel(channel, config);
        if (!botId) throw new Error(`No hay salesbot configurado para canal: ${channel}. Configurar en /settings.`);

        // 1. Escribir respuesta en el campo "Msj Variable"
        await patchLeadField(Number(kommoLeadId), config.response_custom_field_id, d.body);
        // 2. Disparar el salesbot del canal correspondiente
        await runSalesbot(botId, Number(kommoLeadId));

        await supabase.from("drafts").update({ status: "auto_sent", sent_at: new Date().toISOString() }).eq("id", d.id);
        published++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await supabase.from("drafts").update({ status: "failed", agent_metadata: { publish_error: msg } }).eq("id", d.id);
        errors.push({ draft_id: d.id, error: msg });
        failed++;
      }
    }

    if (published > 0) {
      const promise = fetch(`${SUPABASE_URL}/functions/v1/evaluate-outcomes`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
      }).catch((e) => console.warn("trigger evaluate-outcomes:", e));
      // @ts-ignore
      if (typeof EdgeRuntime !== "undefined" && EdgeRuntime.waitUntil) {
        // @ts-ignore
        EdgeRuntime.waitUntil(promise);
      }
    }

    return new Response(JSON.stringify({ ok: true, published, failed, errors }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("publish-to-kommo error:", msg);
    return new Response(JSON.stringify({ ok: false, error: msg }), {
      status: 500, headers: { "content-type": "application/json" },
    });
  }
});
