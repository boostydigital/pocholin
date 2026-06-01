import Link from "next/link";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AcknowledgeButton, AcknowledgeAllButton } from "./alert-actions";
import AlertsRealtime from "./realtime";

export const dynamic = "force-dynamic";

type Alert = {
  id: string;
  kind: string;
  severity: "info" | "warning" | "critical";
  title: string;
  description: string | null;
  ref_table: string | null;
  ref_id: string | null;
  created_at: string;
  acknowledged_at: string | null;
};

const severityBadge: Record<string, string> = {
  critical: "bg-red-100 text-red-700",
  warning: "bg-amber-100 text-amber-700",
  info: "bg-blue-100 text-blue-700",
};

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "ahora";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

function linkFor(alert: Alert, leadByAlert: Map<string, string>): string | null {
  const leadId = leadByAlert.get(alert.id);
  if (leadId) return `/inbox?lead=${leadId}`;
  if (alert.ref_table === "messages" || alert.ref_table === "drafts") return `/inbox`;
  return null;
}

export default async function AlertsPage({ searchParams }: { searchParams: { show?: string } }) {
  const showAcked = searchParams.show === "all";
  const supabase = createSupabaseServerClient();

  const query = supabase
    .from("alerts")
    .select("id, kind, severity, title, description, ref_table, ref_id, created_at, acknowledged_at")
    .order("created_at", { ascending: false })
    .limit(200);
  if (!showAcked) query.is("acknowledged_at", null);
  const { data: alerts } = await query;
  const rows = (alerts ?? []) as Alert[];

  // Resolver lead_id de cada alerta para linkear a la conversación exacta.
  const msgRefIds = rows
    .filter((a) => a.ref_table === "messages" && a.ref_id)
    .map((a) => a.ref_id as string);
  const draftRefIds = rows
    .filter((a) => a.ref_table === "drafts" && a.ref_id)
    .map((a) => a.ref_id as string);

  const leadByAlert = new Map<string, string>();

  if (msgRefIds.length > 0) {
    const { data: msgs } = await supabase
      .from("messages")
      .select("id, lead_id")
      .in("id", msgRefIds);
    const leadByMsg = new Map(
      (msgs ?? []).map((m) => [m.id as string, m.lead_id as string])
    );
    for (const a of rows) {
      if (a.ref_table === "messages" && a.ref_id) {
        const lead = leadByMsg.get(a.ref_id);
        if (lead) leadByAlert.set(a.id, lead);
      }
    }
  }

  if (draftRefIds.length > 0) {
    const { data: drs } = await supabase
      .from("drafts")
      .select("id, messages(lead_id)")
      .in("id", draftRefIds);
    for (const d of (drs ?? []) as Array<{
      id: string;
      messages: { lead_id: string } | { lead_id: string }[] | null;
    }>) {
      const m = Array.isArray(d.messages) ? d.messages[0] : d.messages;
      if (m?.lead_id) {
        const alert = rows.find(
          (a) => a.ref_table === "drafts" && a.ref_id === d.id
        );
        if (alert) leadByAlert.set(alert.id, m.lead_id);
      }
    }
  }

  const unackedCount = rows.filter((a) => !a.acknowledged_at).length;

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8 space-y-6 max-w-4xl">
      <AlertsRealtime />
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">Alerts</h1>
          <p className="text-sm text-neutral-600">
            Drafts fallidos, mensajes que requieren review, regresiones de calidad. Sweep cada 5 min + webhook opcional.
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Link
            href={showAcked ? "/alerts" : "/alerts?show=all"}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-50"
          >
            {showAcked ? "Solo pendientes" : "Ver todas"}
          </Link>
          <AcknowledgeAllButton count={unackedCount} />
        </div>
      </header>

      {rows.length === 0 ? (
        <div className="rounded-xl border border-neutral-200 bg-white p-8 text-center shadow-sm">
          <p className="text-sm text-neutral-600">
            {showAcked ? "Sin alertas en el historial." : "Sin alertas pendientes. 👌"}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((a) => {
            const link = linkFor(a, leadByAlert);
            return (
              <div
                key={a.id}
                className={
                  "rounded-xl border bg-white px-4 py-4 shadow-sm transition-colors " +
                  (a.acknowledged_at
                    ? "border-neutral-200 opacity-60"
                    : "border-neutral-200 hover:border-neutral-300")
                }
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 mb-1.5">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${severityBadge[a.severity]}`}
                      >
                        {a.severity}
                      </span>
                      <span className="inline-flex items-center rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-mono text-neutral-600">
                        {a.kind}
                      </span>
                      <span className="text-xs text-neutral-400">{timeAgo(a.created_at)}</span>
                    </div>
                    <p className="text-sm font-medium text-neutral-900">{a.title}</p>
                    {a.description && (
                      <p className="mt-1 text-xs text-neutral-600 whitespace-pre-wrap">{a.description}</p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-row items-center gap-3 sm:flex-col sm:items-end sm:gap-2">
                    {link && (
                      <Link
                        href={link}
                        className="text-xs font-medium text-neutral-700 hover:underline"
                      >
                        Ver →
                      </Link>
                    )}
                    {!a.acknowledged_at && <AcknowledgeButton alertId={a.id} />}
                    {a.acknowledged_at && (
                      <span className="text-xs text-neutral-400">ack {timeAgo(a.acknowledged_at)}</span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
