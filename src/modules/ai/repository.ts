import { eq } from 'drizzle-orm';
import { getDb, type Database } from '@/db/client';
import { tenants } from '@/db/schema';

/** Gateway registration state of a tenant (ADR-0001). */
export function aiRepo(db: Database = getDb()) {
  return {
    async tenant(tenantId: string) {
      const [row] = await db.select({ id: tenants.id, name: tenants.name, aiRegisteredAt: tenants.aiRegisteredAt }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
      return row ?? null;
    },
    async markRegistered(tenantId: string) {
      await db.update(tenants).set({ aiRegisteredAt: new Date() }).where(eq(tenants.id, tenantId));
    },
  };
}
