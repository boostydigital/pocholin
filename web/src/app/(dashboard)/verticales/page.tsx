import { createSupabaseServerClient } from "@/lib/supabase/server";
import { VerticalRow, NewVerticalForm } from "./vertical-editor";

export const dynamic = "force-dynamic";

type Vertical = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  system_prompt: string;
  auto_reply: boolean;
  requires_review: boolean;
};

export default async function VerticalesPage() {
  const supabase = createSupabaseServerClient();
  const { data: verticals } = await supabase
    .from("verticals")
    .select("id, slug, name, description, system_prompt, auto_reply, requires_review")
    .order("slug");

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8 space-y-6 max-w-6xl">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">Verticales</h1>
          <p className="text-sm text-neutral-600">
            Categorías de mensajes. El clasificador (Haiku) usa la descripción para asignar la vertical;
            el agente (Sonnet) usa el system_prompt como override por vertical.
          </p>
        </div>
        <div className="shrink-0">
          <NewVerticalForm />
        </div>
      </header>

      <div className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[640px]">
            <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500">
              <tr>
                <th className="px-4 py-3 font-medium">Slug</th>
                <th className="px-4 py-3 font-medium">Nombre</th>
                <th className="px-4 py-3 font-medium">auto_reply</th>
                <th className="px-4 py-3 font-medium">requires_review</th>
                <th className="px-4 py-3 font-medium text-right"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {((verticals ?? []) as Vertical[]).map((v) => (
                <VerticalRow key={v.id} vertical={v} />
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
