import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: { saved?: string; alerts_saved?: string };
}) {
  const supabase = createSupabaseServerClient();
  const { data: config } = await supabase
    .from("kommo_publish_config")
    .select("response_custom_field_id, salesbot_wa_id, salesbot_ig_id, salesbot_fb_id, salesbot_tt_id, publishing_enabled, auto_reply_mode, agent_enabled, bypass_review")
    .eq("is_active", true)
    .single();
  const { data: alertCfg } = await supabase
    .from("alert_config")
    .select("webhook_url, webhook_enabled")
    .eq("is_active", true)
    .single();

  const saved = searchParams.saved === "1";
  const alertsSaved = searchParams.alerts_saved === "1";

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8 space-y-6 max-w-3xl">
      <header>
        <h1 className="text-2xl text-neutral-900 font-semibold tracking-tight">Settings — Publicación Kommo</h1>
        <p className="mt-1 text-sm text-neutral-600">
          Configura el campo de respuesta y los salesbots por canal de Pocholin.
        </p>
      </header>

      {saved && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          ✓ Configuración guardada
        </div>
      )}

      <section className="rounded-xl border border-neutral-200 bg-white p-6 shadow-sm space-y-5 text-sm">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-neutral-900">Estado actual</h2>
        </div>
        {config?.agent_enabled && !config?.publishing_enabled && (
          <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-800">
            <span className="font-semibold">Modo validación activo (shadow mode).</span> El agente genera respuestas y las guarda en la plataforma, pero NO las envía a Kommo. Activa Publishing cuando estés listo.
          </div>
        )}
        {!config?.agent_enabled && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
            <span className="font-semibold">Agente deshabilitado.</span> Kill switch activo — no genera ninguna respuesta.
          </div>
        )}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-4">
            <p className="text-xs uppercase tracking-wide text-neutral-500">Agente</p>
            <span className={"mt-2 inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium " + (config?.agent_enabled ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700")}>
              {config?.agent_enabled ? "ACTIVO" : "DESHABILITADO"}
            </span>
          </div>
          <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-4">
            <p className="text-xs uppercase tracking-wide text-neutral-500">Publicación</p>
            <span className={"mt-2 inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium " + (config?.publishing_enabled ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700")}>
              {config?.publishing_enabled ? "ENABLED" : "SHADOW MODE"}
            </span>
          </div>
          <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-4">
            <p className="text-xs uppercase tracking-wide text-neutral-500">Bypass review</p>
            <span className={"mt-2 inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium " + (config?.bypass_review && config?.publishing_enabled ? "bg-amber-100 text-amber-700" : "bg-neutral-200 text-neutral-600")}>
              {config?.bypass_review && config?.publishing_enabled ? "ON" : "OFF"}
            </span>
          </div>
          <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-4">
            <p className="text-xs uppercase tracking-wide text-neutral-500">Campo respuesta</p>
            <p className="mt-2 font-mono text-sm text-neutral-900">{config?.response_custom_field_id ?? 805149}</p>
            <p className="text-xs text-neutral-400">Msj Variable</p>
          </div>
          <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-4">
            <p className="text-xs uppercase tracking-wide text-neutral-500">Salesbots</p>
            <p className="mt-2 text-xs text-neutral-700">
              WA: {config?.salesbot_wa_id ?? "—"}<br/>
              IG: {config?.salesbot_ig_id ?? "—"}<br/>
              FB: {config?.salesbot_fb_id ?? "—"}<br/>
              TT: {config?.salesbot_tt_id ?? "—"}
            </p>
          </div>
        </div>
      </section>

      <form action="/api/settings/kommo" method="post" className="space-y-5 rounded-xl border border-neutral-200 bg-white p-6 shadow-sm">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-neutral-900">Publicación Kommo</h2>
          <p className="mt-1 text-xs text-neutral-400">
            El agente escribe la respuesta en el campo "Msj Variable" (805149 por defecto) y dispara el salesbot del canal correspondiente.
          </p>
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium text-neutral-700">Custom Field ID (response)</label>
          <input type="number" name="response_custom_field_id" defaultValue={config?.response_custom_field_id ?? 805149}
            className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono focus:border-neutral-900 focus:outline-none" />
          <p className="text-xs text-neutral-500">Campo "Msj Variable" de Pocholin. ID por defecto: 805149.</p>
        </div>

        <div className="space-y-3">
          <label className="text-sm font-medium text-neutral-700">Salesbots por canal</label>
          <p className="text-xs text-neutral-500">Cada canal tiene su propio salesbot con la plantilla correspondiente. Deja en blanco los que aún no estén configurados.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              { label: "WhatsApp", name: "salesbot_wa_id", value: config?.salesbot_wa_id },
              { label: "Instagram DM", name: "salesbot_ig_id", value: config?.salesbot_ig_id },
              { label: "Facebook", name: "salesbot_fb_id", value: config?.salesbot_fb_id },
              { label: "TikTok", name: "salesbot_tt_id", value: config?.salesbot_tt_id },
            ].map((field) => (
              <div key={field.name} className="space-y-1">
                <label className="text-xs text-neutral-600">{field.label}</label>
                <input type="number" name={field.name} defaultValue={field.value ?? ""}
                  placeholder="ID del salesbot"
                  className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono focus:border-neutral-900 focus:outline-none" />
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium text-neutral-700">Modo auto_reply</label>
          <select name="auto_reply_mode" defaultValue={config?.auto_reply_mode ?? "auto"}
            className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-900 focus:outline-none">
            <option value="auto">auto — publica directo al canal</option>
            <option value="review_only">review_only — todo va a revisión humana</option>
          </select>
        </div>

        <div className="space-y-2 rounded-lg border border-neutral-200 bg-neutral-50 p-4">
          <label className="flex items-center gap-3 text-sm">
            <input type="checkbox" name="agent_enabled" defaultChecked={config?.agent_enabled ?? true}
              className="h-5 w-5 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900" />
            <span className="font-medium text-neutral-900">Agente habilitado</span>
          </label>
          <p className="text-xs text-neutral-500">Kill switch. Si está desactivado, el agente no genera nada.</p>
        </div>

        <div className="space-y-2 rounded-lg border border-neutral-200 bg-neutral-50 p-4">
          <label className="flex items-center gap-3 text-sm">
            <input type="checkbox" name="publishing_enabled" defaultChecked={config?.publishing_enabled ?? false}
              className="h-5 w-5 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900" />
            <span className="font-medium text-neutral-900">Publishing habilitado</span>
          </label>
          <p className="text-xs text-neutral-500">
            ⚠️ Con <strong>Agente ON + Publishing OFF</strong> = shadow mode (seguro para validar por 1 semana). Actívalo cuando estés listo para producción.
          </p>
        </div>

        <div className={"space-y-2 rounded-lg border p-4 " + (config?.publishing_enabled ? "border-amber-200 bg-amber-50" : "border-neutral-200 bg-neutral-100")}>
          <label className="flex items-center gap-3 text-sm">
            <input type="checkbox" name="bypass_review" defaultChecked={config?.bypass_review ?? false}
              disabled={!config?.publishing_enabled}
              className="h-5 w-5 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 disabled:opacity-40" />
            <span className="font-medium text-neutral-900">Ignorar review (bypass)</span>
          </label>
          <p className="text-xs text-neutral-500">
            Si está activo, publica TODO sin revisión humana. Solo funciona con Publishing habilitado.
          </p>
        </div>

        <button type="submit" className="inline-flex items-center justify-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-800">
          Guardar
        </button>
      </form>

      <header className="pt-2">
        <h2 className="text-xl text-neutral-900 font-semibold tracking-tight">Alertas</h2>
        <p className="mt-1 text-sm text-neutral-600">Webhook para recibir alertas en Slack/Discord (drafts fallidos, mensajes a revisar, regresiones de calidad).</p>
      </header>

      {alertsSaved && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">✓ Configuración de alertas guardada</div>
      )}

      <form action="/api/settings/alerts" method="post" className="space-y-5 rounded-xl border border-neutral-200 bg-white p-6 shadow-sm">
        <div className="space-y-2">
          <label className="text-sm font-medium text-neutral-700">Webhook URL</label>
          <input type="url" name="webhook_url" defaultValue={alertCfg?.webhook_url ?? ""}
            placeholder="https://hooks.slack.com/... o https://discord.com/api/webhooks/..."
            className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono focus:border-neutral-900 focus:outline-none" />
        </div>
        <div className="space-y-2 rounded-lg border border-neutral-200 bg-neutral-50 p-4">
          <label className="flex items-center gap-3 text-sm">
            <input type="checkbox" name="webhook_enabled" defaultChecked={alertCfg?.webhook_enabled ?? false}
              className="h-5 w-5 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900" />
            <span className="font-medium text-neutral-900">Webhook habilitado</span>
          </label>
        </div>
        <button type="submit" className="inline-flex items-center justify-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-800">
          Guardar
        </button>
      </form>
    </div>
  );
}
