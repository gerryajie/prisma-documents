import { sql } from 'drizzle-orm';
import { assertLocalTestDatabase, loadLocalEnv } from '../../scripts/env';
import { createDatabase, type Database } from '@/db/client';

loadLocalEnv();
const url = process.env.TEST_DATABASE_URL;
export const hasTestDb = Boolean(url);
if (url) assertLocalTestDatabase(url);

let handle: Database | undefined;
export function testDb(): Database {
  if (!url) throw new Error('TEST_DATABASE_URL not set');
  handle ??= createDatabase(url);
  return handle;
}

export async function closeTestDb(): Promise<void> {
  if (handle) await (handle as unknown as { $client: { end: () => Promise<void> } }).$client.end();
  handle = undefined;
}

/** Empties every table in the dedicated local *_test database. */
export async function resetDb(): Promise<void> {
  await testDb().execute(sql`TRUNCATE audit_events, notifications, document_followers, document_tags, document_grants, document_texts, document_versions, documents, document_counters, categories, folder_grants, folders, sessions, login_attempts, users, departments, tenants RESTART IDENTITY CASCADE`);
}
