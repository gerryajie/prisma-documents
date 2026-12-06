/**
 * Seeds the fictional demo organization (DMS-FR-023, same organization as the CRM, Inventory, Procurement, Projects and HR demos). Idempotent: the previous demo tenant (found by the fixed
 * demo owner email) is deleted with all its data (FK cascade) and recreated, in one transaction.
 *   DEMO_PASSWORD=... pnpm db:seed            -> DATABASE_URL (local only; runs tsx with the react-server condition
 *                                                because app modules import server-only code)
 *   SEED_ALLOW_REMOTE=1 DEMO_PASSWORD=... pnpm db:seed   -> explicitly approved non-local database
 *   tsx --conditions=react-server scripts/seed.ts --build   -> Vercel build step: does nothing unless SEED_DEMO_ON_BUILD equals the commit
 *                                    SHA being built (one-shot; harmless to leave set) or '1' (remove afterwards)
 *   DEMO_OWNER_EMAIL / DEMO_OWNER_NAME (optional) -> real login for the demo owner, never committed
 *   SEED_DATASET=pcn -> EMPTIES EVERY TABLE first, then seeds the shared PCN demo world (scripts/pcn/shared.ts),
 *                       "PT Prisma Centra Nusantara", consistent with the other five Prisma apps
 * The demo password is read from the environment only; it is never printed, logged or committed.
 */
import bcrypt from 'bcryptjs';
import { and, eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { Database } from '../src/db/client';
import * as schema from '../src/db/schema';
import { deleteObject, listObjects, putObject } from '../src/modules/files/storage';
import { buildDemoData, DEMO_TEAM_EMAILS, DEMO_TENANT_NAME } from './demo-data';
import { insertDemoData } from './demo-insert';
import { loadLocalEnv } from './env';
import { buildPcnDocumentsData } from './pcn-data';
import { PCN_DATASET } from './pcn/shared';
import { wipeAllTables } from './pcn/wipe';

/**
 * Build-time seeding is one-shot: SEED_DEMO_ON_BUILD must equal (a 7+ char prefix of) the commit SHA being built,
 * so the flag can stay set without resetting the demo on later deploys. '1' is accepted for a one-off run but then
 * has to be removed by hand.
 */
function seedRequestedForThisBuild(): boolean {
  const flag = process.env.SEED_DEMO_ON_BUILD?.trim() ?? '';
  const sha = process.env.VERCEL_GIT_COMMIT_SHA ?? '';
  return flag === '1' || (flag.length >= 7 && sha.startsWith(flag));
}

async function main() {
  loadLocalEnv();
  const build = process.argv.includes('--build');
  if (build && !seedRequestedForThisBuild()) { console.log('[seed] SEED_DEMO_ON_BUILD does not target this build; skipping demo seed.'); return; }
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) {
    if (build) { console.log('[seed] no database for this deployment; skipping demo seed.'); return; }
    throw new Error('DATABASE_URL is not set');
  }
  const host = new URL(url).hostname;
  const local = ['localhost', '127.0.0.1', '::1', ''].includes(host);
  if (!local && !build && process.env.SEED_ALLOW_REMOTE !== '1') {
    throw new Error(`Refusing to seed non-local host ${host}. Set SEED_ALLOW_REMOTE=1 only for an approved demo database.`);
  }
  const password = process.env.DEMO_PASSWORD ?? '';
  if (password.length < 10) throw new Error('DEMO_PASSWORD must be set (at least 10 characters).');

  // Optional real login for the demo owner (kept out of the repo; e.g. set in Vercel env).
  const ownerEmail = process.env.DEMO_OWNER_EMAIL?.trim().toLowerCase();
  if (ownerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) throw new Error('DEMO_OWNER_EMAIL is not a valid email address.');
  const owner = ownerEmail ? { email: ownerEmail, name: process.env.DEMO_OWNER_NAME?.trim() || 'Pemilik Demo' } : undefined;
  const pcn = process.env.SEED_DATASET?.trim() === PCN_DATASET;
  const hash = await bcrypt.hash(password, 12);
  const data = pcn ? buildPcnDocumentsData(new Date(), hash, owner) : buildDemoData(new Date(), hash, undefined, owner);
  const pool = new pg.Pool({ connectionString: url, max: 1, ssl: host.endsWith('.neon.tech') ? { rejectUnauthorized: true } : undefined });
  const db = drizzle(pool, { schema });
  let previous: { id: string }[] = [];
  try {
    // Files first (new tenant id, so nothing existing is touched); removed again if the database part fails.
    for (const f of data.files) await putObject(f.key, f.body, f.contentType);
    try {
      await db.transaction(async (tx) => {
        // Previous demo tenant(s): named like the demo org AND containing a fixed demo-team account. A real
        // organization that merely shares the owner's email is never matched, so it can never be deleted here.
        if (pcn) {
          // Every organisation goes (their files are removed below), then the PCN demo world is inserted.
          previous = await tx.select({ id: schema.tenants.id }).from(schema.tenants);
          console.log(`[seed] SEED_DATASET=pcn: emptied ${(await wipeAllTables(tx)).length} tables.`);
        } else {
          previous = await tx.selectDistinct({ id: schema.tenants.id }).from(schema.tenants)
            .innerJoin(schema.users, eq(schema.users.tenantId, schema.tenants.id))
            .where(and(eq(schema.tenants.name, DEMO_TENANT_NAME), inArray(schema.users.email, DEMO_TEAM_EMAILS())));
          for (const t of previous) await tx.delete(schema.tenants).where(eq(schema.tenants.id, t.id)); // cascades to all tenant data
        }
        await insertDemoData(tx as unknown as Database, data);
      });
    } catch (err) {
      for (const f of data.files) await deleteObject(f.key);
      throw err;
    }
    // The previous demo tenant's files (its rows are gone with the cascade).
    let removed = 0;
    const kept = new Set(data.files.map((f) => f.key)); // a re-seed of the same tenant keeps the files just written
    for (const t of previous) for (const o of await listObjects(t.id)) { if (kept.has(o.key)) continue; await deleteObject(o.key); removed++; }
    console.log(`[seed] ${data.tenant.name} on ${host}: ${data.users.length} users, ${data.folders.length} folders, ${data.documents.length} documents, ${data.versions.length} versions, ${data.files.length} files stored${removed ? `, ${removed} old demo files removed` : ''}.`);
    console.log(`[seed] Demo logins: ${data.users.map((u) => `${u.email} (${u.role})`).join(', ')}. Password: the DEMO_PASSWORD you provided.`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => { console.error('[seed] failed:', err instanceof Error ? err.message : err); process.exit(1); });
