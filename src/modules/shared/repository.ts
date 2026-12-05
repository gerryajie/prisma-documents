import { and, asc, eq } from 'drizzle-orm';
import { getDb, type Database } from '@/db/client';
import { auditEvents, users } from '@/db/schema';
import { DomainError, type TenantContext } from './policy';
import { msg } from '@/i18n/translate';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
export type Executor = Database | Tx;

/** Active users of the caller's tenant (owner pickers, filters). */
export async function tenantUsers(ctx: TenantContext, db: Database = getDb()) {
  return db.select({ id: users.id, name: users.name, role: users.role }).from(users)
    .where(and(eq(users.tenantId, ctx.tenantId), eq(users.isActive, true))).orderBy(asc(users.name));
}

/** Ensures a requested owner is an ACTIVE user of the same tenant (composite FKs also enforce the tenant). */
export async function assertActiveMember(ctx: TenantContext, userId: string, db: Executor = getDb()): Promise<void> {
  const [u] = await db.select({ id: users.id }).from(users)
    .where(and(eq(users.id, userId), eq(users.tenantId, ctx.tenantId), eq(users.isActive, true))).limit(1);
  if (!u) throw new DomainError(msg('Pemilik yang dipilih tidak valid.'));
}

/** CRM-FR-017: lightweight audit trail. `details` must never contain secrets. */
export async function audit(db: Executor, ctx: TenantContext, action: string, entityType: string, entityId: string | null, details?: Record<string, unknown>) {
  await db.insert(auditEvents).values({ tenantId: ctx.tenantId, actorId: ctx.userId, action, entityType, entityId, details: details ?? null });
}
