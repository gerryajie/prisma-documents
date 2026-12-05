import { and, count, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { getDb, type Database } from '@/db/client';
import { notifications, users } from '@/db/schema';
import { PAGE_SIZE, pageOffset, type TenantContext } from '@/modules/shared/policy';
import type { Executor } from '@/modules/shared/repository';

export type NotificationKind = typeof notifications.$inferInsert['kind'];
export interface NewNotification { userId: string; kind: NotificationKind; entityType?: string; entityId?: string; details?: Record<string, unknown> }

/**
 * DMS-FR-019 in-app notifications. Writers call `notify` inside their transaction; the actor
 * never notifies themselves and inactive users are skipped. Details hold labels only, never file contents or links.
 */
export async function notify(tx: Executor, ctx: TenantContext, rows: NewNotification[]): Promise<void> {
  const targets = [...new Map(rows.filter((r) => r.userId !== ctx.userId).map((r) => [`${r.userId}:${r.kind}:${r.entityId ?? ''}`, r])).values()];
  if (targets.length === 0) return;
  const active = await tx.select({ id: users.id }).from(users)
    .where(and(eq(users.tenantId, ctx.tenantId), eq(users.isActive, true), inArray(users.id, targets.map((r) => r.userId))));
  const ok = new Set(active.map((u) => u.id));
  const values = targets.filter((r) => ok.has(r.userId)).map((r) => ({
    tenantId: ctx.tenantId, userId: r.userId, kind: r.kind, actorId: ctx.userId, entityType: r.entityType ?? null, entityId: r.entityId ?? null, details: r.details ?? null,
  }));
  if (values.length) await tx.insert(notifications).values(values);
}

/** Where a notification leads: reviewers land in their review queue, everyone else on the document. */
export function notificationHref(n: { kind: string; entityId: string | null }): string {
  if (n.kind === 'review_requested') return '/reviews';
  return n.entityId ? `/documents/${n.entityId}` : '/notifications';
}

export function notificationsRepo(db: Database = getDb()) {
  const actor = alias(users, 'actor');
  const mine = (ctx: TenantContext) => and(eq(notifications.tenantId, ctx.tenantId), eq(notifications.userId, ctx.userId));
  const columns = {
    id: notifications.id, kind: notifications.kind, entityId: notifications.entityId, details: notifications.details,
    readAt: notifications.readAt, createdAt: notifications.createdAt, actorName: actor.name,
  };
  return {
    async summary(ctx: TenantContext) {
      const [[unread], latest] = await Promise.all([
        db.select({ n: count() }).from(notifications).where(and(mine(ctx), isNull(notifications.readAt))),
        db.select(columns).from(notifications).leftJoin(actor, and(eq(actor.tenantId, notifications.tenantId), eq(actor.id, notifications.actorId)))
          .where(mine(ctx)).orderBy(desc(notifications.createdAt)).limit(8),
      ]);
      return { unread: unread?.n ?? 0, latest, now: Date.now() };
    },
    async list(ctx: TenantContext, page: number) {
      const [rows, [total]] = await Promise.all([
        db.select(columns).from(notifications).leftJoin(actor, and(eq(actor.tenantId, notifications.tenantId), eq(actor.id, notifications.actorId)))
          .where(mine(ctx)).orderBy(desc(notifications.createdAt)).limit(PAGE_SIZE).offset(pageOffset(page)),
        db.select({ n: count() }).from(notifications).where(mine(ctx)),
      ]);
      return { rows, total: total?.n ?? 0 };
    },
    /** Marks one of the caller's notifications read; returns where it points (never another user's). */
    async open(ctx: TenantContext, id: string) {
      const [row] = await db.update(notifications).set({ readAt: sql`coalesce(${notifications.readAt}, now())` })
        .where(and(mine(ctx), eq(notifications.id, id))).returning({ kind: notifications.kind, entityId: notifications.entityId });
      return row ?? null;
    },
    async markAllRead(ctx: TenantContext) {
      await db.update(notifications).set({ readAt: new Date() }).where(and(mine(ctx), isNull(notifications.readAt)));
    },
  };
}
