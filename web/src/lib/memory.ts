// Memory client — habla con Anthropic Memory Stores (Managed Agents beta API).
// Los stores se crearon vía scripts/setup-memory-stores.mjs:
//   - pocholin-master  (voz GMT + KB + dreams)
//   - pocholin-leads   (memoria por lead, subdirectorios /{lead_id}/)
//
// La búsqueda semántica NO se hace desde código host: el agente Sonnet, ya
// dentro del contenedor en su sesión CMA, monta /mnt/memory/<store>/ y hace
// grep/glob/read. Acá solo escribimos y listamos.

import Anthropic from "@anthropic-ai/sdk";

export type StoreName = "pocholin-master" | "pocholin-leads";

export type MemoryInsert = {
  storeName: StoreName;
  leadId?: string | null;
  sourceKind: string;            // 'voice_sample' | 'kb_document' | 'conversation' | etc.
  sourceId?: string | null;      // uuid del registro maestro en Supabase
  content: string;
  metadata?: Record<string, unknown>;
};

export type MemoryListItem = {
  id: string;
  path: string;
  contentSizeBytes?: number;
};

export interface MemoryClient {
  insertMany(items: MemoryInsert[]): Promise<string[]>;
  deleteByIds(storeName: StoreName, memoryIds: string[]): Promise<number>;
  listByPathPrefix(opts: {
    storeName: StoreName;
    pathPrefix: string;
    limit?: number;
  }): Promise<MemoryListItem[]>;
}

const STORE_IDS: Record<StoreName, string | undefined> = {
  "pocholin-master": process.env.ANTHROPIC_MEMORY_POCHOLIN_MASTER_ID,
  "pocholin-leads": process.env.ANTHROPIC_MEMORY_POCHOLIN_LEADS_ID,
};

function requireStoreId(name: StoreName): string {
  const id = STORE_IDS[name];
  if (!id) {
    throw new Error(
      `Memory store ${name} no configurado. Corré: node --env-file=.env.local scripts/setup-memory-stores.mjs`
    );
  }
  return id;
}

function pathFor(item: MemoryInsert, chunkIndex: number): string {
  // pocholin-leads: subdirectorio por lead — /{lead_id}/{sourceKind}_{n}.md
  if (item.storeName === "pocholin-leads") {
    if (!item.leadId) throw new Error("leadId requerido para pocholin-leads");
    const slug = (item.sourceKind ?? "memo").replace(/[^a-z0-9_-]/gi, "_");
    return `/${item.leadId}/${slug}_${chunkIndex}.md`;
  }
  // pocholin-master: /{sourceKind}/{sourceId}_{n}.md
  // sourceKind puede llevar `/` para anidar (ej: "voice/chat_export")
  const slug = (item.sourceKind ?? "memo")
    .replace(/[^a-z0-9_/-]/gi, "_")
    .replace(/^\/+|\/+$/g, "")
    .replace(/\/+/g, "/");
  const id = item.sourceId ?? "anon";
  return `/${slug}/${id}_${chunkIndex}.md`;
}

function yamlScalar(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return JSON.stringify(v);
  if (typeof v === "object") return JSON.stringify(v);
  const s = String(v);
  // Si no contiene caracteres especiales, no hace falta quoting
  if (/^[A-Za-z0-9_/.: -]+$/.test(s) && !/^\s|\s$/.test(s)) return s;
  return JSON.stringify(s);
}

function frontmatter(item: MemoryInsert, chunkIndex: number): string {
  const meta = {
    source_kind: item.sourceKind,
    source_id: item.sourceId ?? null,
    lead_id: item.leadId ?? null,
    chunk_index: chunkIndex,
    ...(item.metadata ?? {}),
  };
  const lines = Object.entries(meta)
    .filter(([, v]) => v !== null && v !== undefined)
    .map(([k, v]) => `${k}: ${yamlScalar(v)}`);
  return `---\n${lines.join("\n")}\n---\n\n`;
}

class AnthropicMemoryClient implements MemoryClient {
  private client: Anthropic;

  constructor() {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new Error("ANTHROPIC_API_KEY missing");
    this.client = new Anthropic({ apiKey });
  }

  async insertMany(items: MemoryInsert[]): Promise<string[]> {
    const ids: string[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const storeId = requireStoreId(item.storeName);
      const chunkIndex = Number(item.metadata?.chunk_index ?? i);
      const path = pathFor(item, chunkIndex);
      const content = frontmatter(item, chunkIndex) + item.content;
      const mem = await this.client.beta.memoryStores.memories.create(storeId, {
        path,
        content,
      });
      ids.push(mem.id);
    }
    return ids;
  }

  async deleteByIds(storeName: StoreName, memoryIds: string[]): Promise<number> {
    if (memoryIds.length === 0) return 0;
    const storeId = requireStoreId(storeName);
    let deleted = 0;
    for (const id of memoryIds) {
      try {
        await this.client.beta.memoryStores.memories.delete(id, {
          memory_store_id: storeId,
        });
        deleted++;
      } catch (err) {
        // 404 = ya no existe; ignoramos
        const status = (err as { status?: number }).status;
        if (status !== 404) throw err;
      }
    }
    return deleted;
  }

  async listByPathPrefix({
    storeName,
    pathPrefix,
    limit = 100,
  }: {
    storeName: StoreName;
    pathPrefix: string;
    limit?: number;
  }): Promise<MemoryListItem[]> {
    const storeId = requireStoreId(storeName);
    const out: MemoryListItem[] = [];
    for await (const item of this.client.beta.memoryStores.memories.list(storeId, {
      path_prefix: pathPrefix,
    })) {
      if (item.type !== "memory") continue;
      out.push({
        id: item.id,
        path: item.path,
        contentSizeBytes: item.content_size_bytes,
      });
      if (out.length >= limit) break;
    }
    return out;
  }
}

let cached: MemoryClient | null = null;
export function getMemoryClient(): MemoryClient {
  if (!cached) cached = new AnthropicMemoryClient();
  return cached;
}
