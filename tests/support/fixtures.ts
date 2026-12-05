import { tenants, users } from '@/db/schema';
import type { Role, TenantContext } from '@/modules/shared/policy';
import { testDb } from './db';

let seq = 0;
/** Creates a tenant with one user per requested role and returns ready-made contexts. */
export async function seedTenant(name: string, roles: Role[] = ['owner', 'manager', 'staff', 'staff']) {
  const [tenant] = await testDb().insert(tenants).values({ name }).returning();
  const ctx: TenantContext[] = [];
  for (const role of roles) {
    const [u] = await testDb().insert(users).values({
      tenantId: tenant!.id, email: `${role}-${++seq}-${name.replace(/\W/g, '')}@example.test`, name: `${role} ${seq}`, passwordHash: 'x', role,
    }).returning();
    ctx.push({ tenantId: tenant!.id, userId: u!.id, role });
  }
  return { tenant: tenant!, owner: ctx[0]!, manager: ctx[1]!, staff: ctx[2]!, staff2: ctx[3]!, all: ctx };
}
