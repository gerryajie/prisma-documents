/**
 * Applies pending drizzle migrations. Runs in the Vercel build (`vercel-build`) and locally.
 * Never prints the connection string. Refuses destructive SQL unless ALLOW_DESTRUCTIVE_MIGRATION=true.
 *   pnpm db:migrate           -> DATABASE_URL
 *   pnpm db:migrate --test    -> TEST_DATABASE_URL (must be a local *_test database)
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { findDestructiveStatements } from '../src/db/migration-guard';
import { loadLocalEnv, assertLocalTestDatabase } from './env';

const FOLDER = resolve(process.cwd(), 'src/db/migrations');

async function main() {
  loadLocalEnv();
  const useTest = process.argv.includes('--test');
  const label = useTest ? 'TEST_DATABASE_URL' : 'DATABASE_URL';
  // Neon (Vercel integration) also provides a direct, non-pooled URL: preferred for DDL in migrations.
  const url = useTest ? process.env[label] : (process.env.DATABASE_URL_UNPOOLED || process.env[label]);
  if (!url) {
    // Allows `vercel-build` for preview deployments that intentionally have no database.
    if (process.env.VERCEL && !useTest) { console.log(`[migrate] ${label} not set; skipping migrations (no database for this deployment).`); return; }
    throw new Error(`${label} is not set`);
  }
  if (useTest) assertLocalTestDatabase(url);
  const host = new URL(url).hostname;

  const pool = new pg.Pool({ connectionString: url, max: 1, ssl: /neon\.tech$/.test(host) ? { rejectUnauthorized: true } : undefined });
  try {
    const journal = JSON.parse(readFileSync(resolve(FOLDER, 'meta/_journal.json'), 'utf8')) as { entries: { tag: string; when: number }[] };
    const last = await pool.query('select max(created_at)::bigint as last from drizzle.__drizzle_migrations')
      .then((r) => Number(r.rows[0]?.last ?? 0), () => 0);
    const pending = journal.entries.filter((e) => e.when > last).map((e) => ({ tag: e.tag, sql: readFileSync(resolve(FOLDER, `${e.tag}.sql`), 'utf8') }));
    console.log(`[migrate] target host: ${host} | pending: ${pending.map((p) => p.tag).join(', ') || 'none'}`);

    const findings = findDestructiveStatements(pending);
    if (findings.length && process.env.ALLOW_DESTRUCTIVE_MIGRATION !== 'true') {
      for (const f of findings) console.error(`[migrate] BLOCKED ${f.label} in ${f.migration}: ${f.statement}`);
      throw new Error('Destructive migration refused. Set ALLOW_DESTRUCTIVE_MIGRATION=true for ONE approved deployment.');
    }
    if (findings.length) console.warn(`[migrate] ALLOW_DESTRUCTIVE_MIGRATION=true: applying ${findings.length} destructive statement(s).`);

    await migrate(drizzle(pool), { migrationsFolder: FOLDER });
    console.log('[migrate] done');
  } finally {
    await pool.end();
  }
}

main().catch((err: unknown) => {
  console.error(`[migrate] failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
