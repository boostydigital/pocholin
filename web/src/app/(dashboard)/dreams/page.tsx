import { listDreams, readDream, parseFrontmatter } from "@/lib/memory-list";
import RunButton from "./run-button";
import DeleteDreamButton from "./delete-button";
import ExportImportButtons from "./export-import";

export const dynamic = "force-dynamic";

type SearchParams = { open?: string };

const categoryColor: Record<string, string> = {
  objection_pattern: "bg-blue-100 text-blue-700",
  voice_rule: "bg-purple-100 text-purple-700",
  factual_gap: "bg-amber-100 text-amber-800",
  successful_phrasing: "bg-emerald-100 text-emerald-700",
  anti_pattern: "bg-red-100 text-red-700",
};

export default async function DreamsPage({ searchParams }: { searchParams: SearchParams }) {
  let items: Awaited<ReturnType<typeof listDreams>> = [];
  let listError: string | null = null;
  try {
    items = await listDreams();
  } catch (e) {
    listError = e instanceof Error ? e.message : String(e);
  }

  // Parsear frontmatter desde el path/content
  const parsedItems: Array<{
    id: string;
    path: string;
    category: string;
    vertical: string;
    title: string;
    date: string;
    period: string;
  }> = [];

  for (const it of items) {
    // Leer cada uno es caro; en lugar de eso, parsear desde el path:
    // /dreams/daily/2026-05-11_00_titulo.md
    const m = it.path.match(/^\/dreams\/([^/]+)\/(\d{4}-\d{2}-\d{2})_\d+_(.+)\.md$/);
    parsedItems.push({
      id: it.id,
      path: it.path,
      category: "—",
      vertical: "—",
      title: m?.[3] ?? it.path,
      date: m?.[2] ?? "",
      period: m?.[1] ?? "",
    });
  }

  // Para los items abiertos, leemos el contenido
  let openContent: { meta: Record<string, string>; body: string; path: string } | null = null;
  if (searchParams.open) {
    const dream = await readDream(searchParams.open);
    if (dream) {
      const parsed = parseFrontmatter(dream.content);
      openContent = { meta: parsed.meta, body: parsed.body, path: dream.path };
    }
  }

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8 space-y-6 max-w-6xl">
      <header className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl text-neutral-900 font-semibold tracking-tight">Dreams</h1>
          <p className="mt-1 text-sm text-neutral-600">
            Aprendizajes destilados de conversaciones. El agente los lee como reglas implícitas al responder.
            Schedule: daily 3 AM UTC, weekly domingo 3 AM UTC.
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:items-end">
          <RunButton />
          <ExportImportButtons />
        </div>
      </header>

      {listError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Error listando: {listError}
        </div>
      )}

      {openContent && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 sm:p-6">
          <a
            href="/dreams"
            aria-label="Cerrar"
            className="absolute inset-0 bg-black/40"
          />
          <section className="relative my-8 w-full max-w-3xl rounded-xl border border-neutral-200 bg-white p-6 shadow-xl">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
            <h2 className="text-sm font-mono text-neutral-700 break-all">{openContent.path}</h2>
            <div className="flex items-center gap-4 shrink-0">
              {searchParams.open && (
                <DeleteDreamButton id={searchParams.open} redirectAfter />
              )}
              <a href="/dreams" className="text-xs font-medium text-neutral-500 hover:underline">Cerrar</a>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5 mb-4">
            {openContent.meta.category && (
              <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${categoryColor[openContent.meta.category] ?? "bg-neutral-100 text-neutral-700"}`}>
                {openContent.meta.category}
              </span>
            )}
            {openContent.meta.vertical && (
              <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium bg-neutral-100 text-neutral-700">
                {openContent.meta.vertical}
              </span>
            )}
            {openContent.meta.period && (
              <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium bg-neutral-100 text-neutral-700">
                {openContent.meta.period}
              </span>
            )}
            {openContent.meta.date && (
              <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium bg-neutral-100 text-neutral-700">
                {openContent.meta.date}
              </span>
            )}
          </div>
          <pre className="whitespace-pre-wrap font-sans text-sm text-neutral-600">{openContent.body}</pre>
          </section>
        </div>
      )}

      <section className="space-y-3">
        <h2 className="text-sm font-semibold tracking-tight text-neutral-900">
          Aprendizajes ({parsedItems.length})
        </h2>
        {parsedItems.length === 0 ? (
          <p className="text-sm text-neutral-600">
            Sin dreams todavía. Una vez que haya conversaciones, corren automáticamente nocturno y semanal.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white shadow-sm">
            <table className="w-full text-sm min-w-[640px]">
              <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Fecha</th>
                  <th className="px-4 py-3 font-medium">Período</th>
                  <th className="px-4 py-3 font-medium">Título</th>
                  <th className="px-4 py-3 font-medium text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {parsedItems.map((d) => (
                  <tr key={d.id} className="hover:bg-neutral-50">
                    <td className="px-4 py-3 text-xs text-neutral-600">{d.date}</td>
                    <td className="px-4 py-3 text-xs font-mono text-neutral-600">{d.period}</td>
                    <td className="px-4 py-3 font-mono text-xs text-neutral-900">{d.title}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-4">
                        <a
                          href={`/dreams?open=${d.id}`}
                          className="text-xs font-medium text-neutral-700 hover:underline"
                        >
                          Ver
                        </a>
                        <DeleteDreamButton id={d.id} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
