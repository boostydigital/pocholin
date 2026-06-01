"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Borra un aprendizaje del Memory Store. Tras borrarlo el agente deja
// de leerlo y no lo adopta en próximas respuestas.
export default function DeleteDreamButton({
  id,
  redirectAfter = false,
}: {
  id: string;
  redirectAfter?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function del() {
    if (
      !confirm(
        "¿Borrar este aprendizaje? El agente dejará de adoptarlo en futuras respuestas. No se puede deshacer."
      )
    )
      return;
    setBusy(true);
    const res = await fetch(`/api/dreams/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    setBusy(false);
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      alert(`No se pudo borrar: ${j.error ?? res.status}`);
      return;
    }
    if (redirectAfter) router.push("/dreams");
    router.refresh();
  }

  return (
    <button
      type="button"
      onClick={del}
      disabled={busy}
      className="text-xs font-medium text-red-600 transition-colors hover:text-red-700 hover:underline disabled:opacity-50"
    >
      {busy ? "Borrando…" : "Borrar"}
    </button>
  );
}
