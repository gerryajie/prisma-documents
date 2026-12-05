import { and, asc, count, desc, eq, gte, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import { getDb, type Database } from '@/db/client';
import { categories, documents, users } from '@/db/schema';
import { addDays, todayWib } from '@/lib/dates';
import { seesEverything } from '@/modules/access/policy';
import { accessRepo, visibleDocumentsSql } from '@/modules/access/repository';
import { documentsRepo, latestVersions, statusSql } from '@/modules/documents/repository';
import { EXPIRY_REMINDER_DAYS, type DocumentStatus } from '@/modules/documents/schema';
import type { TenantContext } from '@/modules/shared/policy';

/**
 * DMS-FR-017 dashboard: counts per category and status, documents expiring within 60 days, recent documents, all
 * limited to what the caller may open, and storage use for owner/admin.
 */
export function dashboardRepo(db: Database = getDb()) {
  return {
    async overview(ctx: TenantContext, today = todayWib()) {
      const scope = await accessRepo(db).scope(ctx);
      const latest = latestVersions(db, ctx.tenantId);
      const status = statusSql(latest);
      const visible = and(eq(documents.tenantId, ctx.tenantId), isNull(documents.deletedAt), visibleDocumentsSql(scope));
      const until = addDays(today, EXPIRY_REMINDER_DAYS[0]);
      const [counts, expiring, recent, storage] = await Promise.all([
        db.with(latest).select({ categoryId: categories.id, categoryName: categories.name, status, n: count() }).from(documents)
          .innerJoin(categories, and(eq(categories.tenantId, documents.tenantId), eq(categories.id, documents.categoryId)))
          .leftJoin(latest, eq(latest.documentId, documents.id))
          .where(visible).groupBy(categories.id, categories.name, status).orderBy(asc(categories.name)),
        db.select({
          id: documents.id, number: documents.number, title: documents.title, expiryDate: documents.expiryDate, ownerName: users.name,
          total: sql<number>`count(*) over()`.mapWith(Number),
        }).from(documents)
          .innerJoin(users, and(eq(users.tenantId, documents.tenantId), eq(users.id, documents.ownerId)))
          .where(and(visible, isNull(documents.archivedAt), isNotNull(documents.currentVersionId), gte(documents.expiryDate, today), lte(documents.expiryDate, until)))
          .orderBy(asc(documents.expiryDate), asc(documents.number)).limit(8),
        db.with(latest).select({ id: documents.id, number: documents.number, title: documents.title, updatedAt: documents.updatedAt, categoryName: categories.name, status })
          .from(documents)
          .innerJoin(categories, and(eq(categories.tenantId, documents.tenantId), eq(categories.id, documents.categoryId)))
          .leftJoin(latest, eq(latest.documentId, documents.id))
          .where(visible).orderBy(desc(documents.updatedAt)).limit(8),
        seesEverything(ctx) ? documentsRepo(db).limits(ctx) : null,
      ]);

      const byCategory = new Map<string, { id: string; name: string; counts: Partial<Record<DocumentStatus, number>>; total: number }>();
      const totals: Partial<Record<DocumentStatus, number>> = {};
      for (const r of counts) {
        const c = byCategory.get(r.categoryId) ?? { id: r.categoryId, name: r.categoryName, counts: {}, total: 0 };
        c.counts[r.status] = (c.counts[r.status] ?? 0) + r.n;
        c.total += r.n;
        totals[r.status] = (totals[r.status] ?? 0) + r.n;
        byCategory.set(r.categoryId, c);
      }
      return {
        categories: [...byCategory.values()],
        totals, total: counts.reduce((a, r) => a + r.n, 0),
        expiring: { total: expiring[0]?.total ?? 0, rows: expiring.map(({ total: _t, ...r }) => r) },
        recent, storage, today,
      };
    },
  };
}
