// Edge Function: embed-image (Claude Vision)
// Analiza imágenes con Claude Haiku + visión para generar descripción estructurada.
// Sin OpenAI. Usado cuando el cliente envía una foto del producto que busca.
//
// POST { "image_url": "https://...", "context"?: "texto del mensaje" }
// → 200 { "description": "...", "search_query": "...", "attributes": {...} }

import Anthropic from "npm:@anthropic-ai/sdk@0.95.1";

const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY")!;
const anthropic = new Anthropic({ apiKey: ANTHROPIC_API_KEY });

Deno.serve(async (req: Request) => {
  if (req.method === "GET") return new Response("embed-image OK (Claude Vision)", { status: 200 });
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });

  let body: { image_url?: string; context?: string };
  try { body = await req.json(); } catch {
    return new Response(JSON.stringify({ error: "invalid json" }), {
      status: 400, headers: { "content-type": "application/json" },
    });
  }

  const imageUrl = body.image_url;
  if (!imageUrl) {
    return new Response(JSON.stringify({ error: "image_url requerido" }), {
      status: 400, headers: { "content-type": "application/json" },
    });
  }

  try {
    const response = await anthropic.messages.create({
      model: "claude-haiku-4-5",
      max_tokens: 512,
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "url", url: imageUrl } },
          {
            type: "text",
            text: `Analiza este producto de calzado infantil o artículo de bebé para búsqueda en catálogo.${body.context ? ` Contexto del cliente: "${body.context}"` : ""}

Responde SOLO JSON válido sin markdown:
{
  "description": "descripción natural del producto en español: tipo, color, material, estilo, rango de edad (2-3 oraciones)",
  "category": "Zapato Deportivo|Zapato Colegial|Zapato Casual|Sandalias|Botas|Botín|Coches|Pañaleras|Artículos Bebé|Medias|Juguetes|Otro",
  "color": "color principal del producto",
  "age_range": "bebé (0-24m)|niño pequeño (2-5)|niño (6-12)|general",
  "search_query": "3-5 palabras clave para buscar este producto en el catálogo"
}`,
          },
        ],
      }],
    });

    const block = response.content.find((b) => b.type === "text");
    if (!block || block.type !== "text") throw new Error("no response");

    let parsed: { description: string; category: string; color: string; age_range: string; search_query: string };
    const jsonMatch = block.text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error("no JSON in Claude response");
    parsed = JSON.parse(jsonMatch[0]);

    return new Response(JSON.stringify({
      description: parsed.description,
      search_query: parsed.search_query,
      attributes: { category: parsed.category, color: parsed.color, age_range: parsed.age_range },
    }), { status: 200, headers: { "content-type": "application/json" } });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("embed-image error:", msg);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { "content-type": "application/json" },
    });
  }
});
