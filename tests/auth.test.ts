import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { auditEvents, loginAttempts, sessions, users } from '@/db/schema';
import {
  AuthError, RATE_LIMIT, SESSION_TTL_MS, authenticate, changePassword, createSession, deleteSession, hashToken, registerOrganization, resolveSession,
} from '@/modules/auth/service';
import { closeTestDb, hasTestDb, resetDb, testDb } from './support/db';

const PW = 'correct-horse-battery';
const db = () => testDb();
const register = (email = 'owner@example.test') => registerOrganization(db(), { organization: 'PT Contoh', name: 'Budi Santoso', email, password: PW });

describe.skipIf(!hasTestDb)('auth service (CRM-FR-001..003)', () => {
  beforeEach(async () => { await resetDb(); });
  afterAll(async () => { await closeTestDb(); });

  it('registers an organization with an owner (normalized email, hashed password, audited)', async () => {
    const { tenant, owner } = await register('  Owner@Example.TEST ');
    expect(owner).toMatchObject({ tenantId: tenant.id, email: 'owner@example.test', role: 'owner', mustChangePassword: false });
    expect(owner.passwordHash).not.toContain(PW);
    expect(await db().select().from(auditEvents).where(eq(auditEvents.action, 'organization.create'))).toHaveLength(1);
  });

  it('rejects a duplicate email', async () => {
    await register();
    await expect(register()).rejects.toMatchObject({ code: 'email_taken' });
  });

  it('authenticates valid credentials and records attempts', async () => {
    const { owner } = await register();
    await expect(authenticate(db(), 'OWNER@example.test', PW)).resolves.toMatchObject({ userId: owner.id });
    await expect(authenticate(db(), 'owner@example.test', 'wrong-password')).rejects.toMatchObject({ code: 'invalid_credentials' });
    await expect(authenticate(db(), 'nobody@example.test', PW)).rejects.toMatchObject({ code: 'invalid_credentials' });
    expect(await db().select().from(loginAttempts)).toHaveLength(3);
  });

  it('rate-limits after repeated failures, even for the correct password', async () => {
    await register();
    for (let i = 0; i < RATE_LIMIT.maxFailures; i++) await authenticate(db(), 'owner@example.test', 'nope').catch(() => {});
    await expect(authenticate(db(), 'owner@example.test', PW)).rejects.toMatchObject({ code: 'rate_limited' });
  });

  it('refuses inactive users', async () => {
    const { owner } = await register();
    await db().update(users).set({ isActive: false }).where(eq(users.id, owner.id));
    await expect(authenticate(db(), 'owner@example.test', PW)).rejects.toMatchObject({ code: 'inactive' });
  });

  it('stores only a token hash and resolves sessions until expiry or deactivation', async () => {
    const { tenant, owner } = await register();
    const { token } = await createSession(db(), owner.id, tenant.id);
    const [row] = await db().select().from(sessions);
    expect(row!.tokenHash).toBe(hashToken(token));
    expect(JSON.stringify(row)).not.toContain(token);
    await expect(resolveSession(db(), token)).resolves.toMatchObject({ userId: owner.id, tenantId: tenant.id, tenantName: 'PT Contoh', role: 'owner' });
    await expect(resolveSession(db(), token, new Date(Date.now() + SESSION_TTL_MS + 1000))).resolves.toBeNull();
    await expect(resolveSession(db(), 'forged-token')).resolves.toBeNull();
    await db().update(users).set({ isActive: false }).where(eq(users.id, owner.id));
    await expect(resolveSession(db(), token)).resolves.toBeNull();
  });

  it('logout deletes the session', async () => {
    const { tenant, owner } = await register();
    const { token } = await createSession(db(), owner.id, tenant.id);
    await deleteSession(db(), token);
    await expect(resolveSession(db(), token)).resolves.toBeNull();
  });

  it('changes the password, clears the first-login flag and revokes other sessions only', async () => {
    const { tenant, owner } = await register();
    await db().update(users).set({ mustChangePassword: true }).where(eq(users.id, owner.id));
    const keep = await createSession(db(), owner.id, tenant.id);
    const other = await createSession(db(), owner.id, tenant.id);
    await expect(changePassword(db(), owner.id, 'wrong', 'a-new-password-123')).rejects.toBeInstanceOf(AuthError);
    await changePassword(db(), owner.id, PW, 'a-new-password-123', keep.token);
    await expect(resolveSession(db(), keep.token)).resolves.toMatchObject({ mustChangePassword: false });
    await expect(resolveSession(db(), other.token)).resolves.toBeNull();
    await expect(authenticate(db(), 'owner@example.test', 'a-new-password-123')).resolves.toBeDefined();
  });
});
