"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function AcknowledgeButton({ alertId }: { alertId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function ack() {
    setBusy(true);
    await fetch(`/api/alerts/${alertId}/acknowledge`, { method: "POST" });
    setBusy(false);
    router.refresh();
  }
  return (
    <button
      onClick={ack}
      disabled={busy}
      className="text-xs font-medium text-neutral-700 hover:underline disabled:opacity-50"
    >
      {busy ? "…" : "Acknowledge"}
    </button>
  );
}

export function AcknowledgeAllButton({ count }: { count: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function ack() {
    if (!confirm(`¿Acknowledge ${count} alertas?`)) return;
    setBusy(true);
    await fetch("/api/alerts/acknowledge-all", { method: "POST" });
    setBusy(false);
    router.refresh();
  }
  return (
    <button
      onClick={ack}
      disabled={busy || count === 0}
      className="inline-flex items-center justify-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-50"
    >
      Acknowledge all ({count})
    </button>
  );
}
