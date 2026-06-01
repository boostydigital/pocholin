"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";

// Modal reutilizable: backdrop + tarjeta centrada, montado en body.
function Modal({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (!mounted) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-6"
      onClick={onClose}
    >
      <div
        className="relative my-8 w-full max-w-3xl rounded-xl border border-neutral-200 bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h3 className="truncate text-base font-semibold tracking-tight text-neutral-900">
              {title}
            </h3>
            {subtitle && (
              <p className="mt-0.5 truncate text-xs font-mono text-neutral-500">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="shrink-0 rounded-lg p-1 text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900"
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}

type Vertical = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  system_prompt: string;
  auto_reply: boolean;
  requires_review: boolean;
};

export function VerticalRow({ vertical }: { vertical: Vertical }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  async function toggle(field: "auto_reply" | "requires_review") {
    await fetch(`/api/verticales/${vertical.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [field]: !vertical[field] }),
    });
    router.refresh();
  }

  return (
    <>
      <tr
        className="cursor-pointer transition-colors hover:bg-neutral-50"
        onClick={() => setOpen(true)}
      >
        <td className="px-4 py-3">
          <span className="inline-flex items-center rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-700">
            {vertical.slug}
          </span>
        </td>
        <td className="px-4 py-3 font-medium text-neutral-900">{vertical.name}</td>
        <td className="px-4 py-3">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggle("auto_reply");
            }}
            className={
              "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium transition-colors " +
              (vertical.auto_reply
                ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-200"
                : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200")
            }
          >
            {vertical.auto_reply ? "ON" : "OFF"}
          </button>
        </td>
        <td className="px-4 py-3">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggle("requires_review");
            }}
            className={
              "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium transition-colors " +
              (vertical.requires_review
                ? "bg-amber-100 text-amber-800 hover:bg-amber-200"
                : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200")
            }
          >
            {vertical.requires_review ? "ON" : "OFF"}
          </button>
        </td>
        <td className="px-4 py-3 text-right">
          <span className="text-xs font-medium text-neutral-500">Ver / Editar →</span>
        </td>
      </tr>
      {open && (
        <Modal
          title={vertical.name}
          subtitle={vertical.slug}
          onClose={() => setOpen(false)}
        >
          <VerticalForm
            vertical={vertical}
            onDone={() => {
              setOpen(false);
              router.refresh();
            }}
          />
        </Modal>
      )}
    </>
  );
}

function VerticalForm({ vertical, onDone }: { vertical: Vertical; onDone: () => void }) {
  const [name, setName] = useState(vertical.name);
  const [description, setDescription] = useState(vertical.description ?? "");
  const [system_prompt, setSystemPrompt] = useState(vertical.system_prompt);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/verticales/${vertical.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, description, system_prompt }),
    });
    setBusy(false);
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      setError(j.error ?? "error");
      return;
    }
    onDone();
  }

  async function remove() {
    if (!confirm(`¿Borrar vertical "${vertical.slug}"? Mensajes ya clasificados quedan sin vertical.`)) return;
    await fetch(`/api/verticales/${vertical.id}`, { method: "DELETE" });
    onDone();
  }

  return (
    <form onSubmit={save} className="space-y-4 max-w-3xl">
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-neutral-600">Nombre</label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900 focus:outline-none"
        />
      </div>
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-neutral-600">Descripción (la usa el clasificador)</label>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={2}
          className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900 focus:outline-none"
        />
      </div>
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-neutral-600">System Prompt (override por vertical para el agente)</label>
        <textarea
          value={system_prompt}
          onChange={(e) => setSystemPrompt(e.target.value)}
          rows={10}
          className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900 focus:outline-none"
        />
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-50"
        >
          {busy ? "Guardando…" : "Guardar"}
        </button>
        <button
          type="button"
          onClick={remove}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-600 transition-colors hover:bg-red-50"
        >
          Borrar
        </button>
        <button
          type="button"
          onClick={onDone}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-50"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}

export function NewVerticalForm() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [system_prompt, setSystemPrompt] = useState("");
  const [auto_reply, setAutoReply] = useState(true);
  const [requires_review, setRequiresReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/verticales", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug, name, description, system_prompt, auto_reply, requires_review }),
    });
    setBusy(false);
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      setError(j.error ?? "error");
      return;
    }
    setOpen(false);
    setSlug(""); setName(""); setDescription(""); setSystemPrompt("");
    router.refresh();
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-50 sm:w-auto"
      >
        + Nueva vertical
      </button>
    );
  }
  return (
    <form onSubmit={save} className="w-full space-y-4 rounded-xl border border-neutral-200 bg-white p-5 shadow-sm sm:w-[40rem] max-w-3xl">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-neutral-600">Slug</label>
          <input
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="consultoria_estrategia"
            className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900 focus:outline-none"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-neutral-600">Nombre</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Consultoría estratégica"
            className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900 focus:outline-none"
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-neutral-600">Descripción (la usa el clasificador)</label>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={2}
          className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900 focus:outline-none"
        />
      </div>
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-neutral-600">System Prompt (instrucciones específicas para esta vertical)</label>
        <textarea
          value={system_prompt}
          onChange={(e) => setSystemPrompt(e.target.value)}
          rows={8}
          className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900 focus:outline-none"
        />
      </div>
      <div className="flex flex-wrap gap-4">
        <label className="flex items-center gap-2 text-sm text-neutral-700">
          <input
            type="checkbox"
            checked={auto_reply}
            onChange={(e) => setAutoReply(e.target.checked)}
            className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
          />
          auto_reply
        </label>
        <label className="flex items-center gap-2 text-sm text-neutral-700">
          <input
            type="checkbox"
            checked={requires_review}
            onChange={(e) => setRequiresReview(e.target.checked)}
            className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
          />
          requires_review
        </label>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-50"
        >
          {busy ? "Creando…" : "Crear"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-50"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
