// Crea los Memory Stores de Anthropic para Pocholin:
//   - pocholin-master: voz de ventas + KB de productos + Dreams
//   - pocholin-leads: memoria por cliente (conversación + aprendizajes)
//
// Usage: node --env-file=.env.local scripts/setup-memory-stores.mjs

import Anthropic from "@anthropic-ai/sdk";
import { writeFileSync, readFileSync, existsSync } from "node:fs";

const API_KEY = process.env.ANTHROPIC_API_KEY;
if (!API_KEY) { console.error("✗ ANTHROPIC_API_KEY missing"); process.exit(1); }

const client = new Anthropic({ apiKey: API_KEY });

const STORES = [
  {
    name: "pocholin-master",
    description:
      "Voz de ventas de Pocholin (empresa venezolana de calzado infantil y artículos de bebé): " +
      "reglas de comunicación, ejemplos de chats de venta reales, respuestas auténticas, " +
      "y aprendizajes destilados por Dreams. " +
      "Estructura: /voice/rule/ (reglas), /voice/chat_export/ (chats), /voice/example_response/ (ejemplos), " +
      "/kb/ (KB de productos, precios, políticas), /dreams/ (learnings diarios/semanales). " +
      "ANTES de responder: leer /voice/ para tono, /kb/ para datos de productos, /dreams/ para aprendizajes recientes. " +
      "Reglas no negociables: voz venezolana de negocio (tú/tienes, nunca vos/tenés), " +
      "no prometer descuentos sin autorización, no inventar precios, no responder clientes molestos automáticamente.",
  },
  {
    name: "pocholin-leads",
    description:
      "Memoria por cliente de Pocholin. Estructura: /<lead_id>/conversation.md (historial de la conversación), " +
      "/<lead_id>/learnings.md (observaciones: qué busca, objeciones, ciudad, productos de interés). " +
      "ANTES de responder: leer /<lead_id>/conversation.md y learnings.md si existen. " +
      "DESPUÉS de responder: actualizar conversation.md con el nuevo turno y agregar a learnings.md si aprendiste algo nuevo del cliente.",
  },
];

console.log(`→ Anthropic Memory Stores — Pocholin\n`);

async function listExisting() {
  const stores = [];
  for await (const s of client.beta.memoryStores.list()) stores.push(s);
  return stores;
}

const existing = await listExisting();
const byName = new Map(existing.map((s) => [s.name, s]));
const results = {};

for (const def of STORES) {
  if (byName.has(def.name)) {
    const s = byName.get(def.name);
    console.log(`  exists  ${def.name.padEnd(20)} → ${s.id}`);
    results[def.name] = s.id;
  } else {
    const s = await client.beta.memoryStores.create({ name: def.name, description: def.description });
    console.log(`  created ${def.name.padEnd(20)} → ${s.id}`);
    results[def.name] = s.id;
  }
}

const envPath = new URL("../.env.local", import.meta.url).pathname;
let env = existsSync(envPath) ? readFileSync(envPath, "utf-8") : "";
const upsert = (key, value) => {
  const re = new RegExp(`^${key}=.*$`, "m");
  if (re.test(env)) env = env.replace(re, `${key}=${value}`);
  else env += `\n${key}=${value}`;
};
upsert("ANTHROPIC_MEMORY_POCHOLIN_MASTER_ID", results["pocholin-master"]);
upsert("ANTHROPIC_MEMORY_POCHOLIN_LEADS_ID", results["pocholin-leads"]);
writeFileSync(envPath, env.trimEnd() + "\n");
console.log(`\n✓ IDs persistidos en .env.local`);
