// Migration runner for Supabase via Management API.
// Usage: node --env-file=.env.local scripts/migrate.mjs

import { readFile, readdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(__dirname, "..");
const migrationsDir = join(projectRoot, "supabase", "migrations");

const PROJECT_REF = "abxqhnugcbbfdhlxqmrr";
const TOKEN = process.env.SUPABASE_ACCESS_TOKEN;

if (!TOKEN) {
  console.error("✗ SUPABASE_ACCESS_TOKEN missing. Run with: node --env-file=.env.local scripts/migrate.mjs");
  process.exit(1);
}

async function runQuery(sql) {
  const res = await fetch(
    `https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query: sql }),
    }
  );
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text}`);
  try { return JSON.parse(text); } catch { return text; }
}

async function ensureMigrationsTable() {
  await runQuery(`
    create table if not exists _migrations (
      filename text primary key,
      applied_at timestamptz not null default now()
    );
  `);
}

async function getApplied() {
  const rows = await runQuery(`select filename from _migrations order by filename`);
  return new Set(Array.isArray(rows) ? rows.map((r) => r.filename) : []);
}

async function main() {
  console.log(`→ Pocholin — project ${PROJECT_REF}`);
  await ensureMigrationsTable();
  const applied = await getApplied();
  const files = (await readdir(migrationsDir)).filter((f) => f.endsWith(".sql")).sort();

  let count = 0;
  for (const file of files) {
    if (applied.has(file)) { console.log(`  skip   ${file}`); continue; }
    process.stdout.write(`  apply  ${file} ... `);
    const sql = await readFile(join(migrationsDir, file), "utf-8");
    await runQuery(sql);
    await runQuery(`insert into _migrations (filename) values ('${file.replace(/'/g, "''")}')`);
    console.log("ok");
    count++;
  }
  console.log(count ? `\n✓ ${count} migration(s) applied.` : "\n✓ already up to date.");
}

main().catch((err) => { console.error("\n✗ migration failed:", err.message); process.exit(1); });
