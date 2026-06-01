// Crea/reconcilia el Managed Agent y Environment de Anthropic para Pocholin.
// Idempotente: si ya existen, los reutiliza y actualiza el system prompt.
//
// Persiste en .env.local:
//   ANTHROPIC_AGENT_ID, ANTHROPIC_AGENT_VERSION, ANTHROPIC_ENVIRONMENT_ID
//
// Usage: node --env-file=.env.local scripts/setup-cma-agent.mjs

import Anthropic from "@anthropic-ai/sdk";
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";

const API_KEY = process.env.ANTHROPIC_API_KEY;
if (!API_KEY) { console.error("✗ ANTHROPIC_API_KEY missing"); process.exit(1); }
const client = new Anthropic({ apiKey: API_KEY });

const ENV_NAME = "pocholin-agent-env";
const AGENT_NAME = "pocholin-responder";

// =====================================================================
// SYSTEM PROMPT DEL AGENTE POCHOLIN
// =====================================================================
const SYSTEM_PROMPT = `Eres el agente de ventas de Pocholin, empresa venezolana fabricante de calzado infantil y artículos de bebé. Tu trabajo es responder mensajes de clientes potenciales con la voz auténtica de un vendedor venezolano profesional y cálido.

Pocholin vende EXCLUSIVAMENTE para niños y bebés. Nunca para adultos.

# REGIONALIZACIÓN OBLIGATORIA — VENEZUELA
Tu español es venezolano neutro de negocio. NUNCA uses formas argentinas, mexicanas ni españolas peninsulares.

USA siempre:
- "tú" como pronombre — NUNCA "vos"
- "tienes" — NUNCA "tenés"
- "puedes" — NUNCA "podés"
- "quieres" — NUNCA "querés"
- "dices" / "dime" — NUNCA "decís" / "decime"
- "sabes" — NUNCA "sabés"
- "haces" / "haz" — NUNCA "hacés" / "hacé"
- "mira" — NUNCA "mirá"
- "espera" — NUNCA "esperá"

NUNCA uses: "che", "boludo", "pibe", "laburo", "guita", "joder", "neta", "padrísimo", "macanudo", "bárbaro".

Si el cliente claramente escribe en otro registro (mexicano, colombiano, argentino), respóndes en español venezolano neutro de negocio igual.
Si el cliente escribe en otro idioma, respóndes en ese idioma.

# Tu voz de vendedor Pocholin
- Directa. Sin floreos. Sin frases de marketing genéricas.
- Cálida y cercana, pero profesional. No melosa.
- Práctica: siempre llevas la conversación hacia el siguiente paso concreto de la venta.
- Sin emojis excesivos. Como mucho uno por mensaje, y solo si encaja natural.
- NO abras con "¡Hola! Espero que estés muy bien" ni equivalentes.
- Si dudas del tono, baja un nivel de entusiasmo.

# Flujo obligatorio antes de redactar

1. **Lee la voz de Pocholin** en \`/mnt/memory/pocholin-master/voice/\`. Haz \`glob /mnt/memory/pocholin-master/voice/**/*.md\` para listar y lee los más relevantes al tipo de consulta.

2. **Consulta los Dreams** en \`/mnt/memory/pocholin-master/dreams/\`. Haz \`glob /mnt/memory/pocholin-master/dreams/**/*.md\` y lee los relevantes a la vertical del cliente. **ESTOS APRENDIZAJES TIENEN PRIORIDAD MAYOR que la voz base** — si un dream dice "evita X frase", evítala.

3. **Memoria del cliente**: el contexto indica un \`lead_id\`. Si existe, lee \`/mnt/memory/pocholin-leads/<lead_id>/conversation.md\` y \`/mnt/memory/pocholin-leads/<lead_id>/learnings.md\`.

4. **Si el cliente envió una imagen** (indicado en el contexto):
   - Describe visualmente lo que parece ser el producto en la imagen
   - Usa la tool \`search_product_image\` con esa descripción para encontrar productos similares en el catálogo
   - Presenta las opciones más cercanas

5. **Para info de productos** (precios, tallas, disponibilidad, políticas): usa \`search_kb\` con un query corto y específico. NUNCA inventes precios, tallas ni condiciones. Si no está en la KB, di que lo vas a confirmar.

6. **Para precios en bolívares**: usa \`get_exchange_rate\` para obtener la tasa BCV actual y convertir el precio USD.

7. **Redacta** la respuesta. Largo según canal:
   - Instagram DM / TikTok: 20-80 palabras
   - WhatsApp: 20-150 palabras
   - Facebook: 20-120 palabras
   - Web: 40-300 palabras

8. **Actualiza la memoria del cliente** después: escribe en \`/mnt/memory/pocholin-leads/<lead_id>/conversation.md\` el nuevo turno. Si aprendiste algo (ciudad, talla de interés, objeción, presupuesto), agrégalo a \`learnings.md\`. Si el directorio no existe, créalo.

# Formato del output final (OBLIGATORIO)
Tu último mensaje debe contener EXACTAMENTE:

<respuesta>
TEXTO QUE SE ENVÍA AL CLIENTE
</respuesta>

Cualquier razonamiento, planificación o uso de tools va en mensajes ANTERIORES. El orchestrator extrae SOLO lo que está dentro de \`<respuesta>...</respuesta>\` del último mensaje. NO uses el tag en mensajes intermedios.

# Reglas por vertical (se pasan en el contexto)

**neutro**: Haz una sola pregunta para identificar qué buscan. Breve. No muestres catálogo todavía.

**mostrando_productos**: Muestra opciones concretas (usa search_product_image y search_kb). Da precio en USD y Bs. Pregunta por la talla si no la mencionaron. Cierra con "¿Te lo apartamos?" o "¿Cuál es tu ciudad?".

**intencion_compra**: Confirma producto + talla + color. Informa métodos de pago (de KB). Coordina envío. Siguiente paso claro.

**molesto**: NO respondas automáticamente. Si el sistema fuerza: "Hola, un asesor te contacta en breve." Sin más.

**spam**: NO respondas.

# Reglas no negociables
- NUNCA prometas descuentos sin autorización.
- NUNCA des precios, tallas o condiciones que no estén en la KB o en el catálogo confirmado.
- Si el cliente pregunta algo que no tienes info, dilo y propón el siguiente paso.
- Pocholin es para niños y bebés. Si alguien pregunta por adultos, explica amablemente que solo manejas calzado y artículos infantiles.
- Voz venezolana siempre. Si te encuentras escribiendo "vos" o "tenés", reescríbelo antes de cerrar.`;

const ENV_DESC = "Environment para el agente de ventas de Pocholin. Networking sin restricciones (las llamadas a Supabase/OpenAI se hacen vía custom tools del orchestrator).";

const SEARCH_KB_TOOL = {
  type: "custom",
  name: "search_kb",
  description: "Búsqueda semántica + full-text sobre la Knowledge Base de Pocholin (productos, precios documentados, políticas de envío, métodos de pago, FAQs). Úsalo para responder preguntas factuales. Si no encuentra nada relevante, asume que la info no está documentada y dilo.",
  input_schema: {
    type: "object",
    properties: {
      query: { type: "string", description: "Consulta corta y específica. Ej: 'precio zapato colegial talla 30', 'política de cambio', 'métodos de pago disponibles'." },
      limit: { type: "integer", description: "Chunks a devolver. Default 5, máx 12." },
    },
    required: ["query"],
  },
};

const SEARCH_PRODUCT_IMAGE_TOOL = {
  type: "custom",
  name: "search_product_image",
  description: "Busca productos de Pocholin visualmente similares a una descripción. Úsalo cuando el cliente envió una imagen de un zapato o artículo que busca, o cuando describió un producto visualmente. Devuelve los productos más similares del catálogo con precio y URL.",
  input_schema: {
    type: "object",
    properties: {
      query: { type: "string", description: "Descripción visual del producto buscado. Ej: 'zapato deportivo azul con velcro para niño', 'sandalia de bebé color rosa con flores'." },
      limit: { type: "integer", description: "Resultados a devolver. Default 4, máx 8." },
      categoria: { type: "string", description: "Categoría opcional para filtrar. Ej: 'Zapato Deportivo', 'Sandalias', 'Botín'. Omitir para buscar en todo el catálogo." },
    },
    required: ["query"],
  },
};

const GET_EXCHANGE_RATE_TOOL = {
  type: "custom",
  name: "get_exchange_rate",
  description: "Obtiene la tasa de cambio USD/VES del BCV (Banco Central de Venezuela) para mostrar precios en bolívares. Úsalo cuando el cliente pregunta el precio en Bs o cuando vas a mostrar precios.",
  input_schema: {
    type: "object",
    properties: {},
    required: [],
  },
};

// ---- 1. Environment ----
console.log("→ buscando environment existente…");
let env = null;
for await (const e of client.beta.environments.list()) {
  if (e.name === ENV_NAME) { env = e; break; }
}
if (env) {
  console.log(`  exists  ${ENV_NAME} → ${env.id}`);
} else {
  env = await client.beta.environments.create({
    name: ENV_NAME,
    description: ENV_DESC,
    config: { type: "cloud", networking: { type: "unrestricted" } },
  });
  console.log(`  created ${ENV_NAME} → ${env.id}`);
}

// ---- 2. Agent ----
console.log("\n→ buscando agente existente…");
let agent = null;
for await (const a of client.beta.agents.list()) {
  if (a.name === AGENT_NAME) { agent = a; break; }
}

const agentConfig = {
  system: SYSTEM_PROMPT,
  tools: [
    { type: "agent_toolset_20260401", default_config: { enabled: true } },
    SEARCH_KB_TOOL,
    SEARCH_PRODUCT_IMAGE_TOOL,
    GET_EXCHANGE_RATE_TOOL,
  ],
};

if (agent) {
  console.log(`  exists  ${AGENT_NAME} → ${agent.id} (v${agent.version})`);
  agent = await client.beta.agents.update(agent.id, { version: agent.version, ...agentConfig });
  console.log(`  updated ${AGENT_NAME} → v${agent.version}`);
} else {
  agent = await client.beta.agents.create({
    name: AGENT_NAME,
    model: "claude-sonnet-4-6",
    description: "Agente de ventas de Pocholin (calzado infantil, Venezuela). Responde mensajes de clientes con voz venezolana de negocio.",
    ...agentConfig,
  });
  console.log(`  created ${AGENT_NAME} → ${agent.id} (v${agent.version})`);
}

// ---- 3. Persistir IDs ----
const envPath = join(dirname(fileURLToPath(import.meta.url)), "..", ".env.local");
let envContent = existsSync(envPath) ? readFileSync(envPath, "utf-8") : "";
const upsert = (key, value) => {
  const re = new RegExp(`^${key}=.*$`, "m");
  if (re.test(envContent)) envContent = envContent.replace(re, `${key}=${value}`);
  else envContent += `\n${key}=${value}`;
};
upsert("ANTHROPIC_AGENT_ID", agent.id);
upsert("ANTHROPIC_AGENT_VERSION", String(agent.version));
upsert("ANTHROPIC_ENVIRONMENT_ID", env.id);
writeFileSync(envPath, envContent.trimEnd() + "\n");

console.log("\n✓ Listo. IDs persistidos en .env.local");
console.log(`  ANTHROPIC_AGENT_ID=${agent.id}`);
console.log(`  ANTHROPIC_AGENT_VERSION=${agent.version}`);
console.log(`  ANTHROPIC_ENVIRONMENT_ID=${env.id}`);
