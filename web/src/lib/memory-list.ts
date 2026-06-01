// Helper server-side para listar y leer memories del store pocholin-master.
import Anthropic from "@anthropic-ai/sdk";

export type DreamMeta = {
  id: string;
  path: string;
  contentSizeBytes: number;
  category?: string;
  vertical?: string;
  title?: string;
  date?: string;
  period?: string;
};

export async function listDreams(): Promise<DreamMeta[]> {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! });
  const storeId = process.env.ANTHROPIC_MEMORY_POCHOLIN_MASTER_ID!;
  const out: DreamMeta[] = [];
  for await (const it of client.beta.memoryStores.memories.list(storeId, {
    path_prefix: "/dreams/",
  })) {
    if (it.type !== "memory") continue;
    out.push({
      id: it.id,
      path: it.path,
      contentSizeBytes: it.content_size_bytes,
    });
  }
  return out.sort((a, b) => (a.path < b.path ? 1 : -1));
}

export async function readDream(id: string): Promise<{ path: string; content: string } | null> {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! });
  const storeId = process.env.ANTHROPIC_MEMORY_POCHOLIN_MASTER_ID!;
  try {
    const mem = await client.beta.memoryStores.memories.retrieve(id, { memory_store_id: storeId });
    return { path: mem.path, content: mem.content ?? "" };
  } catch {
    return null;
  }
}

export async function createDream(path: string, content: string): Promise<string> {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! });
  const storeId = process.env.ANTHROPIC_MEMORY_POCHOLIN_MASTER_ID!;
  const mem = await client.beta.memoryStores.memories.create(storeId, { path, content });
  return mem.id;
}

export async function deleteDream(id: string): Promise<boolean> {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! });
  const storeId = process.env.ANTHROPIC_MEMORY_POCHOLIN_MASTER_ID!;
  try {
    await client.beta.memoryStores.memories.delete(id, { memory_store_id: storeId });
    return true;
  } catch (err) {
    // 404 = ya no existe; lo tratamos como borrado.
    const status = (err as { status?: number }).status;
    if (status === 404) return true;
    throw err;
  }
}

export function parseFrontmatter(content: string): { meta: Record<string, string>; body: string } {
  const m = content.match(/^---\n([\s\S]*?)\n---\n\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: content };
  const meta: Record<string, string> = {};
  for (const line of m[1].split("\n")) {
    const kv = line.match(/^([a-z_]+):\s*(.+)$/i);
    if (kv) meta[kv[1]] = kv[2].replace(/^["']|["']$/g, "");
  }
  return { meta, body: m[2] };
}
