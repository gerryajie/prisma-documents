/** Inserts a built demo dataset in foreign-key order (used by the seed and by the database test of the demo data). */
import type { PgTable } from 'drizzle-orm/pg-core';
import type { Database } from '../src/db/client';
import * as schema from '../src/db/schema';
import type { DemoData } from './demo-data';

const CHUNK = 200;

export async function insertDemoData(tx: Database, d: DemoData): Promise<void> {
  const insert = async <T extends PgTable>(table: T, rows: T['$inferInsert'][]) => {
    for (let i = 0; i < rows.length; i += CHUNK) await tx.insert(table).values(rows.slice(i, i + CHUNK) as never);
  };
  await insert(schema.tenants, [d.tenant]);
  await insert(schema.departments, d.departments);
  await insert(schema.users, d.users);
  await insert(schema.categories, d.categories);
  await insert(schema.auditEvents, d.audit);
}
