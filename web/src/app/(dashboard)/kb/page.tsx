import { createSupabaseServerClient } from "@/lib/supabase/server";
import KBUploader from "./kb-uploader";
import DocumentRow from "./document-row";

export const dynamic = "force-dynamic";

export default async function KBPage() {
  const supabase = createSupabaseServerClient();
  const { data: docs } = await supabase
    .from("kb_documents")
    .select("id, title, source_type, total_chunks, created_at")
    .order("created_at", { ascending: false });

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8 space-y-6 max-w-5xl">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">
          Knowledge Base
        </h1>
        <p className="text-sm text-neutral-600">
          Documentos vectorizados que el agente consulta para preguntas factuales (precios, módulos, condiciones).
        </p>
      </header>

      <KBUploader />

      <section className="space-y-3">
        <h2 className="text-sm font-semibold tracking-tight text-neutral-900">
          Documentos indexados ({docs?.length ?? 0})
        </h2>
        {docs && docs.length > 0 ? (
          <div className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[640px]">
                <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Formato</th>
                    <th className="px-4 py-3 font-medium">Título</th>
                    <th className="px-4 py-3 font-medium">Chunks</th>
                    <th className="px-4 py-3 font-medium">Subido</th>
                    <th className="px-4 py-3 font-medium text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {docs.map((d) => (
                    <DocumentRow
                      key={d.id}
                      id={d.id}
                      title={d.title}
                      sourceType={d.source_type}
                      totalChunks={d.total_chunks ?? 0}
                      createdAt={d.created_at}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-neutral-200 bg-white p-8 text-center shadow-sm">
            <p className="text-sm text-neutral-600">
              Vacía. Empieza subiendo un PDF de un curso o una FAQ corta en markdown.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
