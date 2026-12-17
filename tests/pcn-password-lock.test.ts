import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tenants } from '@/db/schema';
import { authenticate, registerOrganization } from '@/modules/auth/service';
import { ssoSettings } from '@/modules/auth/sso-config';
import { provisionFromPcn, type PcnIdentity } from '@/modules/auth/sso-service';
import { usersRepo } from '@/modules/users/repository';
import { closeTestDb, hasTestDb, resetDb, testDb } from './support/db';

/*
 * Akun HebatAI accounts sign in at HebatAI only (its password and optional two-step verification). On a hybrid server an
 * admin of this app must not be able to give them a local password, and an old local password no longer works.
 */
const db = () => testDb();
const SETTINGS = ssoSettings({ SSO_ISSUER_URL: 'https://pcn.example/sso/', SSO_CLIENT_ID: 'cl_test', SSO_CLIENT_SECRET: 'not-a-real-secret' })!;
const owner: PcnIdentity = { sub: 'acc-owner', email: 'lestari@lock.example', name: 'Lestari', tenantId: 'pcn-t1', tenantName: 'PT Lestari', role: 'owner' };
const member: PcnIdentity = { sub: 'acc-member', email: 'andi@lock.example', name: 'Andi', tenantId: 'pcn-t1', tenantName: 'PT Lestari', role: 'member' };
const PASSWORD = 'correct-horse-battery';

describe.skipIf(!hasTestDb)('Akun HebatAI accounts and local passwords (hybrid)', () => {
  beforeEach(async () => { await resetDb(); vi.stubEnv('AUTH_MODE', 'hybrid'); });
  afterEach(() => { vi.unstubAllEnvs(); });
  afterAll(async () => { await closeTestDb(); });

  it('a password account keeps signing in; once linked to Akun HebatAI its local password is refused', async () => {
    const local = await registerOrganization(db(), { organization: 'PT Lestari', name: 'Lestari', email: owner.email, password: PASSWORD });
    await expect(authenticate(db(), owner.email, PASSWORD)).resolves.toMatchObject({ userId: local.owner.id });
    await db().update(tenants).set({ pcnTenantId: 'pcn-t1' }).where(eq(tenants.id, local.tenant.id));
    await provisionFromPcn(db(), owner, SETTINGS);
    await expect(authenticate(db(), owner.email, PASSWORD)).rejects.toMatchObject({ code: 'pcn_account' });
    // a wrong password still says only "wrong", so the message does not reveal which emails are HebatAI accounts
    await expect(authenticate(db(), owner.email, 'wrong-password-1')).rejects.toMatchObject({ code: 'invalid_credentials' });
    // local mode (Akun HebatAI off): the password works again
    vi.stubEnv('AUTH_MODE', 'local');
    await expect(authenticate(db(), owner.email, PASSWORD)).resolves.toMatchObject({ userId: local.owner.id });
  });

  it('an admin cannot reset the password of an Akun HebatAI account', async () => {
    const local = await registerOrganization(db(), { organization: 'PT Lestari', name: 'Lestari', email: 'admin-lokal@lock.example', password: PASSWORD });
    await db().update(tenants).set({ pcnTenantId: 'pcn-t1' }).where(eq(tenants.id, local.tenant.id));
    const m = await provisionFromPcn(db(), member, SETTINGS);
    const ctx = { tenantId: local.tenant.id, userId: local.owner.id, role: 'owner' as const };
    await expect(usersRepo(db()).resetPassword(ctx, m.userId)).rejects.toThrow(/Akun HebatAI/);
    const rows = await usersRepo(db()).list(ctx);
    expect(rows.find((r) => r.id === m.userId)?.pcnAccountId).toBe('acc-member');
    expect(rows.find((r) => r.id === local.owner.id)?.pcnAccountId).toBeNull();
  });
});
