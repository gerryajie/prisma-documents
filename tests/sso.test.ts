import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { auditEvents, categories, sessions, tenants, users } from '@/db/schema';
import { createSession, hashToken, registerOrganization } from '@/modules/auth/service';
import { SSO_STATUS_GRACE_MS, SSO_STATUS_INTERVAL_MS, authMode, isSsoError, pcnLinks, pcnManagedAccount, ssoEnabled, ssoSettings } from '@/modules/auth/sso-config';
import { SsoError, identityFromClaims, provisionFromPcn, ssoSessionStillValid, type PcnIdentity } from '@/modules/auth/sso-service';
import { closeTestDb, hasTestDb, resetDb, testDb } from './support/db';

const db = () => testDb();
const ENV = { SSO_ISSUER_URL: 'https://pcn.example/sso/', SSO_CLIENT_ID: 'cl_docs', SSO_CLIENT_SECRET: 'not-a-real-secret' };
const SETTINGS = ssoSettings(ENV)!;
const owner: PcnIdentity = { sub: 'acc-owner', email: 'lestari@sso.example', name: 'Lestari', tenantId: 'pcn-t1', tenantName: 'PT Lestari', role: 'owner' };
const member: PcnIdentity = { sub: 'acc-member', email: 'andi@sso.example', name: 'Andi', tenantId: 'pcn-t1', tenantName: 'PT Lestari', role: 'member' };

describe('SSO settings (PRS-ARC-003 §4)', () => {
  it('defaults to local sign-in', () => {
    expect(authMode({})).toBe('local');
    expect(authMode({ AUTH_MODE: ' SSO ' })).toBe('sso');
    expect(authMode({ AUTH_MODE: 'other' })).toBe('local');
    expect(authMode({ AUTH_MODE: 'Hybrid' })).toBe('hybrid');
    expect([ssoEnabled({}), ssoEnabled({ AUTH_MODE: 'sso' }), ssoEnabled({ AUTH_MODE: 'hybrid' })]).toEqual([false, true, true]);
    // hybrid: only HebatAI-linked accounts are managed at HebatAI; password accounts keep their password and sign-out here.
    expect(pcnManagedAccount({ pcnAccountId: null }, { AUTH_MODE: 'hybrid' })).toBe(false);
    expect(pcnManagedAccount({ pcnAccountId: 'acc_1' }, { AUTH_MODE: 'hybrid' })).toBe(true);
    expect(pcnManagedAccount({ pcnAccountId: null }, { AUTH_MODE: 'sso' })).toBe(true);
    expect(pcnManagedAccount({ pcnAccountId: 'acc_1' }, {})).toBe(false);
  });

  it('needs issuer, client id and secret; trims the issuer', () => {
    expect(ssoSettings({})).toBeNull();
    expect(ssoSettings({ ...ENV, SSO_CLIENT_SECRET: '' })).toBeNull();
    expect(ssoSettings({ ...ENV, SSO_ISSUER_URL: 'not a url' })).toBeNull();
    expect(SETTINGS).toMatchObject({ issuer: 'https://pcn.example/sso', pcnOrigin: 'https://pcn.example', allowedTenant: null });
    expect(ssoSettings({ ...ENV, SSO_ALLOWED_TENANT: ' t9 ' })?.allowedTenant).toBe('t9');
  });

  it('links to HebatAI registration with this app preselected', () => {
    expect(pcnLinks(ENV)).toEqual({ register: 'https://pcn.example/akun/daftar?app=document', password: 'https://pcn.example/akun/password', portal: 'https://pcn.example/akun' });
    expect(pcnLinks({})).toBeNull();
  });

  it('accepts only known error reasons from the query string', () => {
    expect(isSsoError('denied')).toBe(true);
    expect(isSsoError('<script>')).toBe(false);
    expect(isSsoError(['denied'])).toBe(false);
  });

  it('reads the identity from ID token claims', () => {
    expect(identityFromClaims({ sub: 'a1', email: ' X@Example.COM ', name: 'X', pcn_tenant_id: 't1', pcn_tenant_name: 'PT X', pcn_role: 'owner' }))
      .toEqual({ sub: 'a1', email: 'x@example.com', name: 'X', tenantId: 't1', tenantName: 'PT X', role: 'owner' });
    expect(identityFromClaims({ sub: 'a1', email: 'x@example.com', pcn_tenant_id: 't1', pcn_role: 'admin' })).toMatchObject({ name: 'x@example.com', role: 'member' });
    expect(() => identityFromClaims({ sub: 'a1', email: 'x@example.com' })).toThrow(SsoError);
  });
});

describe.skipIf(!hasTestDb)('first sign-in provisioning and the status check (PRS-ARC-003 §2.2, §2.3)', () => {
  beforeEach(async () => { await resetDb(); });
  afterAll(async () => { await closeTestDb(); });

  it('creates the organisation with its defaults and the HebatAI owner as owner, once', async () => {
    const first = await provisionFromPcn(db(), owner, SETTINGS);
    expect(first.createdTenant).toBe(true);
    const [tenant] = await db().select().from(tenants).where(eq(tenants.id, first.tenant.id));
    expect(tenant).toMatchObject({ name: 'PT Lestari', pcnTenantId: 'pcn-t1' });
    expect((await db().select().from(categories).where(eq(categories.tenantId, tenant!.id))).length).toBeGreaterThan(0);
    const [user] = await db().select().from(users).where(eq(users.id, first.userId));
    expect(user).toMatchObject({ role: 'owner', pcnAccountId: 'acc-owner', email: 'lestari@sso.example', mustChangePassword: false });
    expect(user!.lastLoginAt).toBeInstanceOf(Date);
    expect((await db().select().from(auditEvents)).map((a) => a.action).sort()).toEqual(['organization.create', 'user.create']);

    const again = await provisionFromPcn(db(), { ...owner, name: 'Lestari W.', email: 'lestari.w@sso.example' }, SETTINGS);
    expect(again).toMatchObject({ userId: first.userId, createdTenant: false });
    expect(await db().select().from(tenants)).toHaveLength(1);
    const [renamed] = await db().select().from(users).where(eq(users.id, first.userId));
    expect(renamed).toMatchObject({ name: 'Lestari W.', email: 'lestari.w@sso.example' });
  });

  it('adds other people as staff and keeps the role this app gave them', async () => {
    const { tenant } = await provisionFromPcn(db(), owner, SETTINGS);
    const m = await provisionFromPcn(db(), member, SETTINGS);
    expect(m.tenant.id).toBe(tenant.id);
    await db().update(users).set({ role: 'manager' }).where(eq(users.id, m.userId));
    await provisionFromPcn(db(), { ...member, role: 'owner' }, SETTINGS);
    const [user] = await db().select().from(users).where(eq(users.id, m.userId));
    expect(user!.role).toBe('manager');
  });

  it('creates one organisation when two people of a new customer sign in at once', async () => {
    await Promise.all([provisionFromPcn(db(), owner, SETTINGS), provisionFromPcn(db(), member, SETTINGS)]);
    expect(await db().select().from(tenants)).toHaveLength(1);
    expect(await db().select().from(users)).toHaveLength(2);
  });

  it('refuses another organisation on a single-tenant server', async () => {
    await expect(provisionFromPcn(db(), owner, { allowedTenant: 'pcn-other' })).rejects.toMatchObject({ reason: 'tenant' });
    expect(await db().select().from(tenants)).toHaveLength(0);
  });

  it('links a same-email local account of the linked organisation; refuses one elsewhere', async () => {
    const local = await registerOrganization(db(), { organization: 'PT Lestari', name: 'Lestari', email: owner.email, password: 'correct-horse-battery' });
    await expect(provisionFromPcn(db(), owner, SETTINGS)).rejects.toMatchObject({ reason: 'email_taken' }); // org not linked yet
    await db().update(tenants).set({ pcnTenantId: 'pcn-t1' }).where(eq(tenants.id, local.tenant.id));
    const linked = await provisionFromPcn(db(), owner, SETTINGS);
    expect(linked).toMatchObject({ userId: local.owner.id, createdTenant: false });
    const [user] = await db().select().from(users).where(eq(users.id, local.owner.id));
    expect(user!.pcnAccountId).toBe('acc-owner');
  });

  it('refuses a person deactivated in this app', async () => {
    const { userId } = await provisionFromPcn(db(), owner, SETTINGS);
    await db().update(users).set({ isActive: false }).where(eq(users.id, userId));
    await expect(provisionFromPcn(db(), owner, SETTINGS)).rejects.toMatchObject({ reason: 'inactive' });
  });

  describe('session status check', () => {
    const t0 = new Date('2026-12-06T08:00:00Z');
    const at = (ms: number) => new Date(t0.getTime() + ms);
    const answer = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
    const down = () => vi.fn(async () => { throw new TypeError('fetch failed'); });
    async function signedIn() {
      const { userId, tenant } = await provisionFromPcn(db(), owner, SETTINGS);
      const { token } = await createSession(db(), userId, tenant.id);
      return { token, session: { pcnAccountId: owner.sub, pcnTenantId: owner.tenantId, ssoCheckedAt: t0 } };
    }
    const row = async (token: string) => (await db().select().from(sessions).where(eq(sessions.tokenHash, hashToken(token))))[0];

    it('does not ask HebatAI again within 5 minutes', async () => {
      const { token, session } = await signedIn();
      const f = answer({ active: true });
      expect(await ssoSessionStillValid(db(), token, session, SETTINGS, f, at(SSO_STATUS_INTERVAL_MS - 1))).toBe(true);
      expect(f).not.toHaveBeenCalled();
    });

    it('asks HebatAI after 5 minutes with the client credentials and records the answer', async () => {
      const { token, session } = await signedIn();
      const f = answer({ active: true, check_again_in: 300 });
      expect(await ssoSessionStillValid(db(), token, session, SETTINGS, f, at(SSO_STATUS_INTERVAL_MS))).toBe(true);
      const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe('https://pcn.example/sso/status');
      expect((init.headers as Record<string, string>).authorization).toBe(`Basic ${Buffer.from('cl_docs:not-a-real-secret').toString('base64')}`);
      expect(new URLSearchParams(String(init.body)).get('sub')).toBe('acc-owner');
      expect((await row(token))!.ssoCheckedAt).toEqual(at(SSO_STATUS_INTERVAL_MS));
    });

    it('ends the session when HebatAI says no', async () => {
      const { token, session } = await signedIn();
      expect(await ssoSessionStillValid(db(), token, session, SETTINGS, answer({ active: false, reason: 'organization_suspended' }), at(SSO_STATUS_INTERVAL_MS))).toBe(false);
      expect(await row(token)).toBeUndefined();
    });

    it('keeps the session up to 30 minutes while HebatAI is unreachable', async () => {
      const { token, session } = await signedIn();
      expect(await ssoSessionStillValid(db(), token, session, SETTINGS, down(), at(SSO_STATUS_GRACE_MS - 1))).toBe(true);
      expect(await ssoSessionStillValid(db(), token, session, SETTINGS, answer({ error: 'server_error' }, 503), at(SSO_STATUS_GRACE_MS - 1))).toBe(true);
      expect(await ssoSessionStillValid(db(), token, session, SETTINGS, down(), at(SSO_STATUS_GRACE_MS))).toBe(false);
      expect(await row(token)).toBeDefined(); // not deleted: HebatAI never said no
    });

    it('refuses sessions of local accounts', async () => {
      const { token } = await signedIn();
      const f = answer({ active: true });
      expect(await ssoSessionStillValid(db(), token, { pcnAccountId: null, pcnTenantId: null, ssoCheckedAt: null }, SETTINGS, f, t0)).toBe(false);
      expect(f).not.toHaveBeenCalled();
    });
  });
});
