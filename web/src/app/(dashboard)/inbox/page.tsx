import Link from "next/link";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import RealtimeRefresher from "./realtime-refresher";
import DraftActions from "./draft-actions";
import ScrollToBottom from "./scroll-to-bottom";
import ReviewActions from "./review-actions";
import ChannelIcon from "./channel-icon";
import InboxFilters from "./filters";

export const dynamic = "force-dynamic";

type SearchParams = {
  lead?: string;
  q?: string;
  channel?: string;
  vertical?: string;
  estado?: string;
  urgent?: string;
  rango?: string;
  sort?: string;
};

function withinRange(iso: string | null, rango: string): boolean {
  if (!rango) return true;
  if (!iso) return false;
  const age = Date.now() - new Date(iso).getTime();
  const H = 3600_000;
  const D = 24 * H;
  if (rango === "1h") return age <= H;
  if (rango === "today") return age <= D;
  if (rango === "7d") return age <= 7 * D;
  if (rango === "30d") return age <= 30 * D;
  return true;
}

function normChannel(ch: string | null): string {
  if (!ch) return "other";
  const c = ch.toLowerCase();
  if (c.includes("whatsapp") || c === "waba") return "whatsapp";
  if (c.includes("instagram")) return "instagram";
  if (c.includes("facebook") || c === "fb") return "facebook";
  if (c.includes("tiktok")) return "tiktok";
  if (c.includes("telegram")) return "telegram";
  return "other";
}

function badge(text: string, color: "neutral" | "green" | "amber" | "red" | "blue") {
  const colors = {
    neutral: "bg-neutral-100 text-neutral-700",
    green: "bg-emerald-100 text-emerald-700",
    amber: "bg-amber-100 text-amber-800",
    red: "bg-red-100 text-red-700",
    blue: "bg-blue-100 text-blue-700",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${colors[color]}`}
    >
      {text}
    </span>
  );
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "ahora";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d`;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default async function InboxPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const supabase = createSupabaseServerClient();
  const selectedLead = searchParams.lead ?? null;

  // 1) Leads activos (con al menos un mensaje, ordenados por último mensaje)
  const { data: leads } = await supabase
    .from("leads")
    .select(
      "id, display_name, channel, kommo_lead_id, last_message_at, messages!inner(id, content, direction, requires_human_review, created_at, classification, verticals(slug))"
    )
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .limit(50);

  // Trabajamos lead-by-lead: para cada uno sacamos el último mensaje y flag de review
  type LeadRow = {
    id: string;
    display_name: string | null;
    channel: string | null;
    kommo_lead_id: number | null;
    last_message_at: string | null;
    lastMsg: { content: string; direction: string; vertical: string | null; requires_review: boolean; created_at: string } | null;
    hasReviewPending: boolean;
    verticals: string[];
    maxUrgency: number;
    maxToxicity: number;
    msgCount: number;
  };

  const allLeadRows: LeadRow[] = (leads ?? []).map((l) => {
    const msgs = ((l as unknown as { messages?: Array<{
      content: string;
      direction: string;
      requires_human_review: boolean;
      created_at: string;
      classification: Record<string, unknown> | null;
      verticals: { slug: string } | null;
    }> }).messages ?? []);
    const sorted = msgs.sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
    const last = sorted[0] ?? null;
    const verticals = Array.from(
      new Set(msgs.map((m) => m.verticals?.slug).filter(Boolean) as string[])
    );
    let maxUrgency = 0;
    let maxToxicity = 0;
    for (const m of msgs) {
      const cls = (m.classification ?? {}) as Record<string, unknown>;
      maxUrgency = Math.max(maxUrgency, Number(cls.urgency ?? 0) || 0);
      maxToxicity = Math.max(maxToxicity, Number(cls.toxicity ?? 0) || 0);
    }
    return {
      id: l.id,
      display_name: l.display_name,
      channel: l.channel,
      kommo_lead_id: l.kommo_lead_id,
      last_message_at: l.last_message_at,
      lastMsg: last
        ? {
            content: last.content,
            direction: last.direction,
            vertical: last.verticals?.slug ?? null,
            requires_review: last.requires_human_review,
            created_at: last.created_at,
          }
        : null,
      hasReviewPending: sorted.some((m) => m.direction === "inbound" && m.requires_human_review),
      verticals,
      maxUrgency,
      maxToxicity,
      msgCount: msgs.length,
    };
  });

  // Opciones disponibles (derivadas de los datos cargados)
  const channelOptions = Array.from(
    new Set(allLeadRows.map((l) => normChannel(l.channel)))
  ).sort();
  const verticalOptions = Array.from(
    new Set(allLeadRows.flatMap((l) => l.verticals))
  ).sort();

  // Filtros activos
  const fQ = (searchParams.q ?? "").trim().toLowerCase();
  const fChannel = searchParams.channel ?? "";
  const fVertical = searchParams.vertical ?? "";
  const fEstado = searchParams.estado ?? "";
  const fUrgent = searchParams.urgent === "1";
  const fRango = searchParams.rango ?? "";
  const fSort = searchParams.sort ?? "recent";

  const leadRows = allLeadRows
    .filter((l) => {
      if (fQ) {
        const hay = `${l.display_name ?? ""} ${l.kommo_lead_id ?? ""} ${l.lastMsg?.content ?? ""}`.toLowerCase();
        if (!hay.includes(fQ)) return false;
      }
      if (fChannel && normChannel(l.channel) !== fChannel) return false;
      if (fVertical && !l.verticals.includes(fVertical)) return false;
      if (fUrgent && l.maxUrgency < 4) return false;
      if (fEstado === "review" && !l.hasReviewPending) return false;
      if (fEstado === "waiting" && l.lastMsg?.direction !== "inbound") return false;
      if (fEstado === "answered" && l.lastMsg?.direction !== "outbound") return false;
      if (fEstado === "toxic" && l.maxToxicity <= 0.3) return false;
      if (fRango && !withinRange(l.last_message_at, fRango)) return false;
      return true;
    })
    .sort((a, b) => {
      const ta = a.last_message_at ? +new Date(a.last_message_at) : 0;
      const tb = b.last_message_at ? +new Date(b.last_message_at) : 0;
      if (fSort === "oldest") return ta - tb;
      if (fSort === "urgency")
        return b.maxUrgency - a.maxUrgency || tb - ta;
      if (fSort === "messages") return b.msgCount - a.msgCount || tb - ta;
      return tb - ta; // recent (default)
    });

  const hasActiveFilters =
    !!fQ ||
    !!fChannel ||
    !!fVertical ||
    !!fEstado ||
    fUrgent ||
    !!fRango ||
    fSort !== "recent";

  // Querystring de filtros (sin lead) para preservarlos al elegir conversación
  const filterParams = new URLSearchParams();
  if (fQ) filterParams.set("q", searchParams.q!.trim());
  if (fChannel) filterParams.set("channel", fChannel);
  if (fVertical) filterParams.set("vertical", fVertical);
  if (fEstado) filterParams.set("estado", fEstado);
  if (fUrgent) filterParams.set("urgent", "1");
  if (fRango) filterParams.set("rango", fRango);
  if (fSort !== "recent") filterParams.set("sort", fSort);
  const filterQS = filterParams.toString();

  // 2) Conversación seleccionada
  type MessageRow = {
    id: string;
    direction: string;
    content: string;
    source: string | null;
    kommo_message_id: string | null;
    requires_human_review: boolean;
    answered_by_draft_id: string | null;
    classification: Record<string, unknown> | null;
    created_at: string;
    verticals: { slug: string } | null;
  };
  type DraftRow = {
    id: string;
    message_id: string;
    body: string;
    edited_body: string | null;
    status: string;
    agent_metadata: Record<string, unknown> | null;
    sent_at: string | null;
    created_at: string;
  };
  let lead: LeadRow | null = null;
  let messages: MessageRow[] = [];
  const draftsByMessage = new Map<string, DraftRow>();

  if (selectedLead) {
    lead = allLeadRows.find((l) => l.id === selectedLead) ?? null;
    const { data: msgs } = await supabase
      .from("messages")
      .select(
        "id, direction, content, source, kommo_message_id, requires_human_review, answered_by_draft_id, classification, created_at, verticals(slug)"
      )
      .eq("lead_id", selectedLead)
      .order("created_at", { ascending: true })
      .limit(100);
    // Supabase tipa joins anidados como array; aplanamos a single
    messages = ((msgs ?? []) as unknown as Array<MessageRow & { verticals: { slug: string }[] | { slug: string } | null }>).map(
      (m) => ({
        ...m,
        verticals: Array.isArray(m.verticals) ? m.verticals[0] ?? null : m.verticals,
      })
    );

    const msgIds = messages.map((m) => m.id);
    if (msgIds.length > 0) {
      const { data: drafts } = await supabase
        .from("drafts")
        .select("id, message_id, body, edited_body, status, agent_metadata, sent_at, created_at")
        .in("message_id", msgIds);
      for (const d of (drafts ?? []) as unknown as DraftRow[]) draftsByMessage.set(d.message_id, d);
    }
  }

  // 3) Counters de header
  const pendingReview = allLeadRows.filter((l) => l.hasReviewPending).length;
  const totalActive = allLeadRows.length;
  const shownCount = leadRows.length;

  const leadName = lead ? (lead.display_name ?? `Lead ${lead.kommo_lead_id ?? "?"}`) : "";

  return (
    <div className="flex h-full bg-neutral-50">
      <RealtimeRefresher />

      {/* Sidebar de leads — siempre en desktop; en móvil sólo si NO hay lead */}
      <aside
        className={
          "flex-col border-r border-neutral-200 bg-white lg:flex lg:w-96 " +
          (selectedLead ? "hidden w-full" : "flex w-full")
        }
      >
        <div className="border-b border-neutral-200 px-5 py-4">
          <h1 className="text-lg font-semibold tracking-tight text-neutral-900">Inbox</h1>
          <p className="mt-1 text-xs text-neutral-500">
            {hasActiveFilters ? (
              <>
                <span className="font-medium text-neutral-700">{shownCount}</span> de{" "}
                {totalActive} leads ·{" "}
              </>
            ) : (
              <>{totalActive} leads · </>
            )}
            <span className={pendingReview > 0 ? "font-medium text-amber-700" : ""}>
              {pendingReview} pendientes de review
            </span>
          </p>
          <InboxFilters
            channels={channelOptions}
            verticals={verticalOptions}
            collapsible
          />
        </div>
        <div className="flex-1 overflow-y-auto">
          {leadRows.length === 0 ? (
            <p className="p-5 text-sm text-neutral-500">Sin conversaciones todavía.</p>
          ) : (
            <ul className="divide-y divide-neutral-100">
              {leadRows.map((l) => {
                const name = l.display_name ?? `Lead ${l.kommo_lead_id ?? "?"}`;
                const active = selectedLead === l.id;
                return (
                  <li key={l.id}>
                    <Link
                      href={`/inbox?lead=${l.id}${filterQS ? `&${filterQS}` : ""}`}
                      className={
                        "block px-4 py-3 transition-colors " +
                        (active ? "bg-neutral-100" : "hover:bg-neutral-50")
                      }
                    >
                      <div className="flex items-start gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-[11px] font-semibold text-white">
                          {initials(name)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <p className="truncate text-sm font-medium text-neutral-900">
                              {name}
                            </p>
                            <span className="shrink-0 text-[11px] text-neutral-400">
                              {l.last_message_at ? timeAgo(l.last_message_at) : "—"}
                            </span>
                          </div>
                          {l.lastMsg && (
                            <p className="mt-0.5 truncate text-xs text-neutral-500">
                              {l.lastMsg.direction === "outbound" ? "→ " : ""}
                              {l.lastMsg.content}
                            </p>
                          )}
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            {l.channel && (
                              <ChannelIcon channel={l.channel} size={16} className="shrink-0" />
                            )}
                            {l.lastMsg?.vertical && badge(l.lastMsg.vertical, "blue")}
                            {l.hasReviewPending && badge("review", "amber")}
                          </div>
                        </div>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      {/* Conversación — siempre en desktop; en móvil sólo si HAY lead */}
      <section
        className={
          "min-w-0 flex-1 flex-col bg-neutral-50 lg:flex " +
          (selectedLead ? "flex" : "hidden lg:flex")
        }
      >
        {lead ? (
          <>
            {/* Header sticky de la conversación */}
            <header className="sticky top-0 z-10 border-b border-neutral-200 bg-white px-5 py-3">
              <div className="flex items-center gap-3">
                <Link
                  href={filterQS ? `/inbox?${filterQS}` : "/inbox"}
                  className="-ml-1 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-neutral-600 transition-colors hover:bg-neutral-100 lg:hidden"
                >
                  ← Volver
                </Link>
                <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-[11px] font-semibold text-white lg:flex">
                  {initials(leadName)}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold tracking-tight text-neutral-900">
                    {leadName}
                  </p>
                  <p className="flex items-center gap-1.5 truncate text-xs text-neutral-500">
                    <span>kommo_lead_id: {lead.kommo_lead_id ?? "—"} · canal:</span>
                    {lead.channel ? (
                      <>
                        <ChannelIcon channel={lead.channel} size={15} className="shrink-0" />
                        <span>{lead.channel}</span>
                      </>
                    ) : (
                      <span>—</span>
                    )}
                  </p>
                </div>
                {lead.hasReviewPending && (
                  <div className="shrink-0">{badge("review pending", "amber")}</div>
                )}
              </div>
            </header>

            {/* Lista de mensajes scrollable */}
            <div className="flex-1 overflow-y-auto">
              <div className="mx-auto max-w-3xl space-y-4 px-4 py-6 sm:px-6">
                {messages.map((m) => {
                  const cls = (m.classification ?? {}) as Record<string, unknown>;
                  const draft = draftsByMessage.get(m.id);
                  const isInbound = m.direction === "inbound";
                  return (
                    <div key={m.id} className="space-y-2">
                      <div
                        className={
                          "flex " + (isInbound ? "justify-start" : "justify-end")
                        }
                      >
                        <div
                          className={
                            "max-w-[85%] rounded-2xl border px-4 py-3 shadow-sm " +
                            (isInbound
                              ? "rounded-tl-md border-neutral-200 bg-white"
                              : "rounded-tr-md border-blue-200 bg-blue-50")
                          }
                        >
                          <div className="mb-1.5 flex flex-wrap items-center gap-1">
                            {badge(isInbound ? "lead" : "agent", isInbound ? "neutral" : "blue")}
                            {m.verticals?.slug && badge(m.verticals.slug, "blue")}
                            {m.requires_human_review && badge("review", "amber")}
                            {Number(cls.urgency ?? 0) >= 4 && badge(`urg ${cls.urgency}`, "red")}
                            {Number(cls.toxicity ?? 0) > 0.3 && badge(`tox ${Number(cls.toxicity).toFixed(1)}`, "red")}
                          </div>
                          <p className="whitespace-pre-wrap text-sm text-neutral-900">{m.content}</p>
                          <div className="mt-1.5 text-right text-[11px] text-neutral-400">
                            {timeAgo(m.created_at)}
                          </div>
                          {cls.reasoning ? (
                            <details className="mt-2">
                              <summary className="cursor-pointer text-xs text-neutral-400 hover:text-neutral-600">
                                ver clasificación
                              </summary>
                              <pre className="mt-1 whitespace-pre-wrap font-mono text-xs text-neutral-500">
                                {JSON.stringify(cls, null, 2)}
                              </pre>
                            </details>
                          ) : null}
                        </div>
                      </div>

                      {/* Draft (agent response) si existe */}
                      {draft && (
                        <div className="flex justify-end">
                          <div className="max-w-[85%] rounded-2xl rounded-tr-md border border-emerald-200 bg-emerald-50 px-4 py-3 shadow-sm">
                            <div className="mb-1.5 flex flex-wrap items-center gap-1">
                              {badge("draft", "green")}
                              {badge(
                                draft.status,
                                draft.status === "auto_sent" || draft.status === "sent"
                                  ? "green"
                                  : draft.status === "failed"
                                  ? "red"
                                  : draft.status === "rejected"
                                  ? "neutral"
                                  : "amber"
                              )}
                            </div>
                            <p className="whitespace-pre-wrap text-sm text-neutral-900">
                              {draft.edited_body ?? draft.body}
                            </p>
                            <div className="mt-1.5 text-right text-[11px] text-neutral-400">
                              {draft.sent_at ? `enviado ${timeAgo(draft.sent_at)}` : timeAgo(draft.created_at)}
                            </div>
                            <div className="mt-3 border-t border-emerald-200/70 pt-3">
                              <DraftActions
                                draftId={draft.id}
                                body={draft.edited_body ?? draft.body}
                                status={draft.status}
                              />
                            </div>
                            {typeof draft.agent_metadata?.publish_error === "string" && (
                              <details className="mt-2">
                                <summary className="cursor-pointer text-xs text-red-600">
                                  ver error de publicación
                                </summary>
                                <pre className="mt-1 whitespace-pre-wrap font-mono text-xs text-red-700">
                                  {String(draft.agent_metadata.publish_error)}
                                </pre>
                              </details>
                            )}
                          </div>
                        </div>
                      )}

                      {isInbound &&
                        m.requires_human_review &&
                        !draft &&
                        !m.answered_by_draft_id && (
                          <div className="flex justify-end">
                            <div className="max-w-[85%]">
                              <ReviewActions messageId={m.id} />
                            </div>
                          </div>
                        )}
                    </div>
                  );
                })}
                <ScrollToBottom
                  dep={`${selectedLead}:${messages.length}:${messages[messages.length - 1]?.id ?? ""}:${draftsByMessage.size}`}
                />
              </div>
            </div>
          </>
        ) : (
          <div className="flex h-full items-center justify-center p-6">
            <p className="text-sm text-neutral-500">
              Seleccioná un lead de la lista para ver la conversación.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
