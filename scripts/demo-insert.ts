/** Inserts a built demo dataset in foreign-key order (used by the seed and by the database test of the demo data). */
import { and, eq } from 'drizzle-orm';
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
  await insert(schema.folders, d.folders);
  await insert(schema.folderGrants, d.folderGrants);
  await insert(schema.documents, d.documents);
  await insert(schema.documentVersions, d.versions);
  const updatedAt = new Map(d.documents.map((x) => [x.id, x.updatedAt!]));
  for (const c of d.current) { // keeps the built updatedAt (the column's $onUpdate would set it to now)
    await tx.update(schema.documents).set({ currentVersionId: c.versionId, updatedAt: updatedAt.get(c.documentId) })
      .where(and(eq(schema.documents.tenantId, d.tenant.id), eq(schema.documents.id, c.documentId)));
  }
  await insert(schema.documentTexts, d.texts);
  await insert(schema.documentTags, d.tags);
  await insert(schema.documentGrants, d.documentGrants);
  await insert(schema.documentFollowers, d.followers);
  await insert(schema.documentCounters, d.counters);
  await insert(schema.notifications, d.notifications);
  await insert(schema.auditEvents, d.audit);
}
