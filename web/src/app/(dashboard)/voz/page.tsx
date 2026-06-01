import { createSupabaseServerClient } from "@/lib/supabase/server";
import VoiceUploader from "./voice-uploader";
import SampleRow from "./sample-row";

export const dynamic = "force-dynamic";

export default async function VozPage() {
  const supabase = createSupabaseServerClient();
  const { data: samples } = await supabase
    .from("voice_samples")
    .select("id, type, title, metadata, ingested_at, created_at")
    .order("created_at", { ascending: false });

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8 space-y-6 max-w-5xl">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">Voz Pocholin</h1>
        <p className="text-sm text-neutral-600">
          Ingerí chats reales, transcripciones y reglas. Los chunks se guardan en{" "}
          <span className="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[11px] text-neutral-700">pocholin-master</span>{" "}
          (Memory Store stub).
        </p>
      </header>

      <VoiceUploader />

      <section className="space-y-3">
        <h2 className="text-sm font-semibold tracking-tight text-neutral-900">
          Samples ingeridos ({samples?.length ?? 0})
        </h2>
        {samples && samples.length > 0 ? (
          <div className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[640px]">
                <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Tipo</th>
                    <th className="px-4 py-3 font-medium">Título</th>
                    <th className="px-4 py-3 font-medium">Chunks</th>
                    <th className="px-4 py-3 font-medium">Ingerido</th>
                    <th className="px-4 py-3 font-medium text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {samples.map((s) => {
                    const metadata = (s.metadata ?? {}) as Record<string, unknown>;
                    const chunkCount = Number(metadata.chunks_count ?? 0);
                    return (
                      <SampleRow
                        key={s.id}
                        id={s.id}
                        type={s.type}
                        title={s.title}
                        chunkCount={chunkCount}
                        ingestedAt={s.ingested_at}
                      />
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-neutral-200 bg-white p-8 text-center shadow-sm">
            <p className="text-sm text-neutral-600">
              Todavía no has cargado nada. Empieza por una regla corta describiendo tu voz.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
