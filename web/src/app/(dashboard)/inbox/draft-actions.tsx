"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function DraftActions({
  draftId,
  body,
  status,
}: {
  draftId: string;
  body: string;
  status: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draftBody, setDraftBody] = useState(body);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function act(action: "approve" | "reject", payload?: object) {
    setBusy(action);
    setError(null);
    const res = await fetch(`/api/drafts/${draftId}/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload ?? {}),
    });
    setBusy(null);
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      setError(j.error ?? "error");
      return;
    }
    setEditing(false);
    router.refresh();
  }

  if (status === "sent" || status === "auto_sent") {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
        ✓ Enviado al canal
      </span>
    );
  }
  if (status === "rejected") {
    return <span className="text-xs text-neutral-500">Rechazado</span>;
  }
  if (status === "failed") {
    return <span className="text-xs font-medium text-red-600">Falló publicación</span>;
  }

  return (
    <div className="space-y-2.5">
      {editing ? (
        <textarea
          value={draftBody}
          onChange={(e) => setDraftBody(e.target.value)}
          rows={4}
          className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
        />
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {!editing && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-50"
          >
            Editar
          </button>
        )}
        <button
          type="button"
          disabled={busy !== null}
          onClick={() =>
            act("approve", editing ? { body: draftBody } : undefined)
          }
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-50"
        >
          {busy === "approve" ? "Enviando…" : editing ? "Aprobar editado" : "Aprobar y enviar"}
        </button>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => act("reject")}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-600 transition-colors hover:bg-red-50 disabled:opacity-50"
        >
          Rechazar
        </button>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
