import { createSupabaseServerClient } from "@/lib/supabase/server";
import { GraderRow, NewGraderForm } from "./grader-editor";

export const dynamic = "force-dynamic";

type GraderRowType = {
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

type AggRow = {
  grader_id: string;
  grader_slug: string;
  total: number;
  avg_score: number | null;
  passed: number;
};

export default async function OutcomesPage() {
  const supabase = createSupabaseServerClient();

  const { data: graders } = await supabase
    .from("graders")
    .select("id, slug, name, description, prompt, scale, weight, enabled, source")
    .order("slug");

  // Aggregate por grader (últimos 30d)
  const { data: outcomes } = await supabase
    .from("outcomes")
    .select("grader_id, score, passed, graders(slug)")
    .gte("created_at", new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString());

  const byGrader = new Map<string, AggRow>();
  for (const o of (outcomes ?? []) as Array<{
    grader_id: string;
    score: number | null;
    passed: boolean | null;
    graders: { slug: string } | { slug: string }[] | null;
  }>) {
    const gv = o.graders;
    const slug = (Array.isArray(gv) ? gv[0]?.slug : gv?.slug) ?? "?";
    const existing = byGrader.get(o.grader_id as string) ?? {
      grader_id: o.grader_id as string,
      grader_slug: slug,
      total: 0,
      avg_score: 0,
      passed: 0,
    };
    existing.total += 1;
    if (typeof o.score === "number") existing.avg_score = (existing.avg_score ?? 0) + Number(o.score);
    if (o.passed === true) existing.passed += 1;
    byGrader.set(o.grader_id as string, existing);
  }
  const aggs = Array.from(byGrader.values()).map((v) => ({
    ...v,
    avg_score: v.total > 0 ? Number(((v.avg_score as number) / v.total).toFixed(3)) : null,
  }));

  const totalEvals = aggs.reduce((s, a) => s + a.total, 0);
  const totalPassed = aggs.reduce((s, a) => s + a.passed, 0);
  const scored = aggs.filter((a) => a.avg_score !== null);
  const overallAvg =
    scored.length > 0
      ? Number(
          (
            scored.reduce((s, a) => s + (a.avg_score as number), 0) / scored.length
          ).toFixed(3),
        )
      : null;
  const overallPassRate =
    totalEvals > 0 ? Math.round((totalPassed / totalEvals) * 100) : null;

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8 space-y-6 max-w-6xl">
      <header>
        <h1 className="text-2xl text-neutral-900 font-semibold tracking-tight">Outcomes</h1>
        <p className="mt-1 text-sm text-neutral-600">
          Graders que evalúan calidad de respuestas. Editable; cambios afectan próximas evaluaciones.
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold tracking-tight text-neutral-900">
          Resumen últimos 30 días
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
            <p className="text-xs uppercase tracking-wide text-neutral-500">
              Evaluaciones
            </p>
            <p className="mt-2 text-3xl font-semibold tracking-tight text-neutral-900">
              {totalEvals}
            </p>
          </div>
          <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
            <p className="text-xs uppercase tracking-wide text-neutral-500">
              Score promedio
            </p>
            <p className="mt-2 text-3xl font-semibold tracking-tight text-neutral-900">
              {overallAvg !== null ? overallAvg.toFixed(3) : "—"}
            </p>
          </div>
          <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
            <p className="text-xs uppercase tracking-wide text-neutral-500">
              Pass rate
            </p>
            <p className="mt-2 text-3xl font-semibold tracking-tight text-neutral-900">
              {overallPassRate !== null ? `${overallPassRate}%` : "—"}
            </p>
          </div>
        </div>
        {aggs.length === 0 ? (
          <p className="text-sm text-neutral-600">
            Sin evaluaciones todavía. Una vez que se envíen respuestas, los graders corren automáticamente.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white shadow-sm">
            <table className="w-full text-sm min-w-[640px]">
              <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Grader</th>
                  <th className="px-4 py-3 font-medium">Evaluaciones</th>
                  <th className="px-4 py-3 font-medium">Score promedio</th>
                  <th className="px-4 py-3 font-medium">Pass rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {aggs.map((a) => (
                  <tr key={a.grader_id} className="hover:bg-neutral-50">
                    <td className="px-4 py-3 font-mono text-xs text-neutral-700">{a.grader_slug}</td>
                    <td className="px-4 py-3 text-neutral-600">{a.total}</td>
                    <td className="px-4 py-3 text-neutral-600">
                      {a.avg_score !== null ? a.avg_score.toFixed(3) : "—"}
                    </td>
                    <td className="px-4 py-3 text-neutral-600">
                      {a.total > 0 ? `${Math.round((a.passed / a.total) * 100)}%` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <h2 className="text-sm font-semibold tracking-tight text-neutral-900">Graders</h2>
          <NewGraderForm />
        </div>
        <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white shadow-sm">
          <table className="w-full text-sm min-w-[640px]">
            <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500">
              <tr>
                <th className="px-4 py-3 font-medium">Slug</th>
                <th className="px-4 py-3 font-medium">Nombre</th>
                <th className="px-4 py-3 font-medium">Escala</th>
                <th className="px-4 py-3 font-medium">Peso</th>
                <th className="px-4 py-3 font-medium">Fuente</th>
                <th className="px-4 py-3 font-medium">Estado</th>
                <th className="px-4 py-3 font-medium text-right"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {(graders ?? []).map((g) => (
                <GraderRow key={g.id} grader={g as GraderRowType} />
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
