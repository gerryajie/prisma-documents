/**
 * Empties every application table (schema `public`) before the HebatAI demo dataset is inserted; the migration journal
 * (schema `drizzle`) is kept. Identical in all six HebatAI apps (scripts/pcn/wipe.ts). Destructive by design: only
 * used by `scripts/seed.ts` when SEED_DATASET=pcn, which the Product Owner approved for the demo deployments.
 */
import { sql } from 'drizzle-orm';

type Executor = { execute: (query: ReturnType<typeof sql.raw>) => PromiseLike<unknown> };

export async function wipeAllTables(tx: Executor): Promise<string[]> {
  const res = (await tx.execute(sql.raw(`select tablename from pg_tables where schemaname = 'public' order by tablename`))) as { rows?: { tablename: string }[] } | { tablename: string }[];
  const rows = Array.isArray(res) ? res : res.rows ?? [];
  const tables = rows.map((r) => r.tablename).filter((t) => /^[a-z0-9_]+$/.test(t));
  if (tables.length) await tx.execute(sql.raw(`truncate table ${tables.map((t) => `public."${t}"`).join(', ')} restart identity cascade`));
  return tables;
}
