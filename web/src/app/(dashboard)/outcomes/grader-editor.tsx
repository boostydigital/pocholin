"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Grader = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  prompt: string;
  scale: "numeric_0_1" | "pass_fail";
  weight: number;
  enabled: boolean;
  source: "llm_judge" | "automatic" | "manual";
};

export function GraderRow({ grader }: { grader: Grader }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [enabled, setEnabled] = useState(grader.enabled);
  const [busy, setBusy] = useState(false);

  async function toggle() {
    setBusy(true);
    const newVal = !enabled;
    setEnabled(newVal);
    await fetch(`/api/graders/${grader.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: newVal }),
    });
    setBusy(false);
    router.refresh();
  }

  return (
    <>
      <tr className="hover:bg-neutral-50">
        <td className="px-4 py-3 font-mono text-xs text-neutral-700">{grader.slug}</td>
        <td className="px-4 py-3 text-neutral-900">{grader.name}</td>
        <td className="px-4 py-3 text-xs text-neutral-600">{grader.scale}</td>
        <td className="px-4 py-3 text-xs text-neutral-600">{grader.weight}</td>
        <td className="px-4 py-3 text-xs text-neutral-600">{grader.source}</td>
        <td className="px-4 py-3">
          <button
            type="button"
            disabled={busy}
            onClick={toggle}
            className={
              "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium disabled:opacity-50 " +
              (enabled
                ? "bg-emerald-100 text-emerald-700"
                : "bg-neutral-100 text-neutral-600")
            }
          >
            {enabled ? "ON" : "OFF"}
          </button>
        </td>
        <td className="px-4 py-3 text-right">
          <button
            type="button"
            onClick={() => setOpen(!open)}
            className="text-xs font-medium text-neutral-700 hover:underline"
          >
            {open ? "Cerrar" : "Editar"}
          </button>
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={7} className="bg-neutral-50 px-4 py-4">
            <GraderForm grader={grader} onDone={() => { setOpen(false); router.refresh(); }} />
          </td>
        </tr>
      )}
    </>
  );
}

function GraderForm({ grader, onDone }: { grader: Grader; onDone: () => void }) {
  const [name, setName] = useState(grader.name);
  const [description, setDescription] = useState(grader.description ?? "");
  const [prompt, setPrompt] = useState(grader.prompt);
  const [scale, setScale] = useState(grader.scale);
  const [weight, setWeight] = useState(grader.weight);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/graders/${grader.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, description, prompt, scale, weight }),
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
    if (!confirm(`¿Borrar grader "${grader.slug}"?`)) return;
    await fetch(`/api/graders/${grader.id}`, { method: "DELETE" });
    onDone();
  }

  return (
    <form onSubmit={save} className="space-y-4 max-w-3xl">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="text-xs font-medium text-neutral-600">Nombre</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900 focus:outline-none"
          />
        </div>
        <div>
          <label className="text-xs font-medium text-neutral-600">Peso</label>
          <input
            type="number"
            step="0.1"
            value={weight}
            onChange={(e) => setWeight(Number(e.target.value))}
            className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900 focus:outline-none"
          />
        </div>
      </div>
      <div>
        <label className="text-xs font-medium text-neutral-600">Descripción</label>
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900 focus:outline-none"
        />
      </div>
      <div>
        <label className="text-xs font-medium text-neutral-600">Prompt</label>
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={8}
          className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900 focus:outline-none"
        />
      </div>
      <div>
        <label className="text-xs font-medium text-neutral-600">Escala</label>
        <select
          value={scale}
          onChange={(e) => setScale(e.target.value as "numeric_0_1" | "pass_fail")}
          className="mt-1 block rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900 focus:outline-none disabled:opacity-50"
          disabled={grader.source === "automatic"}
        >
          <option value="numeric_0_1">numeric_0_1</option>
          <option value="pass_fail">pass_fail</option>
        </select>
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
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-600 transition-colors hover:bg-red-50"
        >
          Borrar
        </button>
        <button
          type="button"
          onClick={onDone}
          className="inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-neutral-600 transition-colors hover:underline"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}

export function NewGraderForm() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [prompt, setPrompt] = useState("");
  const [scale, setScale] = useState<"numeric_0_1" | "pass_fail">("numeric_0_1");
  const [weight, setWeight] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/graders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        slug, name, description, prompt, scale, weight,
        source: "llm_judge", enabled: true,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      setError(j.error ?? "error");
      return;
    }
    setOpen(false);
    setSlug(""); setName(""); setDescription(""); setPrompt(""); setWeight(1);
    router.refresh();
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="inline-flex items-center justify-center gap-2 rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-50"
      >
        + Nuevo grader
      </button>
    );
  }
  return (
    <form onSubmit={save} className="w-full space-y-4 rounded-xl border border-neutral-200 bg-white p-6 shadow-sm max-w-3xl">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="text-xs font-medium text-neutral-600">Slug</label>
          <input
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="follows_instructions"
            className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900 focus:outline-none"
          />
        </div>
        <div>
          <label className="text-xs font-medium text-neutral-600">Nombre</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Sigue instrucciones"
            className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900 focus:outline-none"
          />
        </div>
      </div>
      <div>
        <label className="text-xs font-medium text-neutral-600">Descripción</label>
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900 focus:outline-none"
        />
      </div>
      <div>
        <label className="text-xs font-medium text-neutral-600">Prompt (system para Haiku)</label>
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={6}
          placeholder="Eres un evaluador imparcial. Tu única tarea es decidir si la respuesta del agente cumple con X. Devolvé JSON: {score: 0.0-1.0, reasoning: '...'}"
          className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900 focus:outline-none"
        />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="text-xs font-medium text-neutral-600">Escala</label>
          <select
            value={scale}
            onChange={(e) => setScale(e.target.value as "numeric_0_1" | "pass_fail")}
            className="mt-1 block rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900 focus:outline-none"
          >
            <option value="numeric_0_1">numeric_0_1</option>
            <option value="pass_fail">pass_fail</option>
          </select>
        </div>
        <div>
          <label className="text-xs font-medium text-neutral-600">Peso</label>
          <input
            type="number"
            step="0.1"
            value={weight}
            onChange={(e) => setWeight(Number(e.target.value))}
            className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900 focus:outline-none"
          />
        </div>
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
          className="inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-neutral-600 transition-colors hover:underline"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
