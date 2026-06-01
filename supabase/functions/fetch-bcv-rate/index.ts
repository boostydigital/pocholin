// Edge Function: fetch-bcv-rate
// Obtiene la tasa de cambio USD/VES del BCV (Banco Central de Venezuela)
// y la guarda en la tabla currency_rates (ya existe en Supabase).
// Invocada por pg_cron una vez al día a las 9 AM VET.
//
// El BCV publica la tasa en https://www.bcv.org.ve/ — parseamos el HTML.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false },
});

async function fetchBcvRate(): Promise<number | null> {
  try {
    const res = await fetch("https://www.bcv.org.ve/", {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; PocholinBot/1.0)" },
    });
    if (!res.ok) throw new Error(`BCV HTTP ${res.status}`);
    const html = await res.text();

    // BCV publica el dólar en un div con id="dolar"
    // Buscar el patrón del precio: números con punto o coma decimal
    const match = html.match(/id="dolar"[\s\S]*?<strong>([\d,.]+)<\/strong>/i)
      ?? html.match(/USD[\s\S]{0,200}?([\d]{1,3}[.,][\d]{2,6})/);

    if (!match) throw new Error("BCV: no se encontró tasa USD/VES en el HTML");

    const raw = match[1].replace(/\./g, "").replace(",", ".");
    const rate = parseFloat(raw);
    if (!isFinite(rate) || rate < 10) throw new Error(`BCV: tasa inválida: ${raw}`);
    return rate;
  } catch (err) {
    console.error("fetchBcvRate error:", err);
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "GET") return new Response("fetch-bcv-rate OK", { status: 200 });
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });

  try {
    const rate = await fetchBcvRate();
    if (!rate) {
      return new Response(JSON.stringify({ ok: false, error: "no se pudo obtener tasa BCV" }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    }

    // Marcar la tasa anterior como inactiva y guardar la nueva
    await supabase
      .from("currency_rates")
      .update({ active: false })
      .eq("currency_from", "USD")
      .eq("currency_to", "VES")
      .eq("active", true);

    const { error } = await supabase.from("currency_rates").insert({
      currency_from: "USD",
      currency_to: "VES",
      rate,
      source: "BCV",
      active: true,
    });

    if (error) throw new Error(`insert rate: ${error.message}`);

    console.log(`BCV rate updated: 1 USD = ${rate} VES`);
    return new Response(JSON.stringify({ ok: true, rate, currency: "USD/VES" }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("fetch-bcv-rate error:", msg);
    return new Response(JSON.stringify({ ok: false, error: msg }), {
      status: 500, headers: { "content-type": "application/json" },
    });
  }
});
