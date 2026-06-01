// Edge Function: alerts-scan
// Detecta problemas del sistema y crea alertas:
//   - draft_failed: drafts con status=failed en las últimas 24h
//   - human_review_needed: mensajes inbound con requires_human_review=true sin draft enviado
//   - outcomes_regression: grader promedio < 70% del baseline 7d previos

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false },
});

async function upsertAlert(opts: {
  kind: string;
  severity: "info" | "warning" | "critical";
  title: string;
  description?: string;
  refTable?: string;
  refId?: string;
  metadata?: Record<string, unknown>;
}) {
  const { data: existing } = await supabase
    .from("alerts")
    .select("id")
    .eq("kind", opts.kind)
    .eq("ref_table", opts.refTable ?? "")
    .eq("ref_id", opts.refId ?? "00000000-0000-0000-0000-000000000000")
    .is("acknowledged_at", null)
    .maybeSingle();

  if (existing) return;

  await supabase.from("alerts").insert({
    kind: opts.kind,
    severity: opts.severity,
    title: opts.title,
    description: opts.description,
    ref_table: opts.refTable,
    ref_id: opts.refId,
    metadata: opts.metadata ?? {},
  });
}

async function sendWebhook(alert: Record<string, unknown>, webhookUrl: string) {
  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: `*[${alert.severity}]* ${alert.title}\n${alert.description ?? ""}`,
        alert,
      }),
    });
  } catch (e) {
    console.warn("webhook send failed:", e);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "GET") return new Response("alerts-scan OK", { status: 200 });
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });

  try {
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const newAlerts: Array<Record<string, unknown>> = [];

    // 1. draft_failed
    const { data: failedDrafts } = await supabase
      .from("drafts")
      .select("id, message_id, agent_metadata")
      .eq("status", "failed")
      .gte("created_at", since24h);

    for (const d of failedDrafts ?? []) {
      const meta = d.agent_metadata as Record<string, unknown>;
      const alert = {
        kind: "draft_failed",
        severity: "critical" as const,
        title: "Draft fallido",
        description: meta.error ? `Error: ${meta.error}` : "El agente no pudo generar una respuesta.",
        refTable: "drafts",
        refId: d.id as string,
      };
      await upsertAlert(alert);
      newAlerts.push(alert);
    }

    // 2. human_review_needed
    const { data: reviewMessages } = await supabase
      .from("messages")
      .select("id, lead_id, classification, created_at")
      .eq("direction", "inbound")
      .eq("requires_human_review", true)
      .is("answered_by_draft_id", null)
      .gte("created_at", since24h);

    for (const m of reviewMessages ?? []) {
      const cls = (m.classification ?? {}) as Record<string, unknown>;
      const toxicity = Number(cls.toxicity ?? 0);
      const alert = {
        kind: "human_review_needed",
        severity: toxicity >= 0.5 ? "critical" as const : "warning" as const,
        title: "Mensaje requiere revisión humana",
        description: `Lead ${m.lead_id} — toxicidad ${toxicity.toFixed(2)}`,
        refTable: "messages",
        refId: m.id as string,
        metadata: { toxicity },
      };
      await upsertAlert(alert);
      newAlerts.push(alert);
    }

    // 3. outcomes_regression
    const { data: graders } = await supabase
      .from("graders")
      .select("id, slug, name")
      .eq("enabled", true)
      .eq("source", "llm_judge");

    const since7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    for (const g of graders ?? []) {
      const { data: recent } = await supabase
        .from("outcomes")
        .select("score")
        .eq("grader_id", g.id)
        .gte("created_at", since24h)
        .not("score", "is", null);

      const { data: baseline } = await supabase
        .from("outcomes")
        .select("score")
        .eq("grader_id", g.id)
        .gte("created_at", since7d)
        .lt("created_at", since24h)
        .not("score", "is", null);

      if ((recent?.length ?? 0) < 5 || (baseline?.length ?? 0) < 5) continue;

      const avgRecent = recent!.reduce((s, r) => s + Number(r.score), 0) / recent!.length;
      const avgBase = baseline!.reduce((s, r) => s + Number(r.score), 0) / baseline!.length;

      if (avgBase > 0 && avgRecent < avgBase * 0.7) {
        const today = new Date().toISOString().slice(0, 10);
        const alert = {
          kind: "outcomes_regression",
          severity: "warning" as const,
          title: `Regresión en ${g.name}`,
          description: `Promedio 24h: ${avgRecent.toFixed(2)} vs baseline 7d: ${avgBase.toFixed(2)}`,
          refTable: "graders",
          refId: g.id as string,
          metadata: { grader_slug: g.slug, avg_recent: avgRecent, avg_baseline: avgBase, date: today },
        };
        await upsertAlert(alert);
        newAlerts.push(alert);
      }
    }

    // Webhook si está configurado
    if (newAlerts.length > 0) {
      const { data: cfg } = await supabase
        .from("alert_config")
        .select("webhook_url, webhook_enabled, webhook_kinds")
        .eq("is_active", true)
        .maybeSingle();

      if (cfg?.webhook_enabled && cfg?.webhook_url) {
        for (const a of newAlerts) {
          const kinds = cfg.webhook_kinds as string[];
          if (kinds.includes(a.kind as string)) {
            await sendWebhook(a, cfg.webhook_url);
          }
        }
      }
    }

    return new Response(JSON.stringify({ ok: true, alerts_created: newAlerts.length }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("alerts-scan error:", msg);
    return new Response(JSON.stringify({ ok: false, error: msg }), {
      status: 500, headers: { "content-type": "application/json" },
    });
  }
});
