import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { loginAttempts, tenants } from '@/db/schema';
import { codeMatches, registrationMode, registrationState } from '@/modules/auth/registration';
import { RATE_LIMIT, REGISTRATION_CODE_KEY, registerOrganization } from '@/modules/auth/service';
import { closeTestDb, hasTestDb, resetDb, testDb } from './support/db';

// PRS-ARC-002 A1: who may register a new organisation.
const CODE = 'kode-uji-7f3a9c2e41';
const input = (email: string, code?: string) => ({ organization: 'PT Contoh', name: 'Budi Santoso', email, password: 'correct-horse-battery', code });

describe('registration mode (PRS-ARC-002 A1)', () => {
  it('is open when empty, and closed for unknown values so a typo never opens sign-up', () => {
    expect(registrationMode({})).toBe('open');
    expect(registrationMode({ REGISTRATION_MODE: ' OPEN ' })).toBe('open');
    expect(registrationMode({ REGISTRATION_MODE: 'first' })).toBe('first');
    expect(registrationMode({ REGISTRATION_MODE: 'code' })).toBe('code');
    expect(registrationMode({ REGISTRATION_MODE: 'closed' })).toBe('closed');
    expect(registrationMode({ REGISTRATION_MODE: 'close' })).toBe('closed');
  });

  it('matches the code exactly, and never without a configured code', () => {
    expect(codeMatches(` ${CODE} `, { REGISTRATION_CODE: CODE })).toBe(true);
    expect(codeMatches(CODE.toUpperCase(), { REGISTRATION_CODE: CODE })).toBe(false);
    expect(codeMatches('', { REGISTRATION_CODE: CODE })).toBe(false);
    expect(codeMatches(CODE, {})).toBe(false);
  });
});

describe.skipIf(!hasTestDb)('registration in the database (PRS-ARC-002 A1)', () => {
  const db = () => testDb();
  beforeEach(async () => { await resetDb(); });
  afterAll(async () => { await closeTestDb(); });

  it('closed: nobody registers and the pages hide the form', async () => {
    const env = { REGISTRATION_MODE: 'closed' };
    await expect(registerOrganization(db(), input('a@example.test'), env)).rejects.toMatchObject({ code: 'registration_closed' });
    expect(await registrationState(db(), env)).toEqual({ open: false, needsCode: false });
    expect(await db().select().from(tenants)).toHaveLength(0);
  });

  it('first: only the first organisation, also when two arrive at once', async () => {
    const env = { REGISTRATION_MODE: 'first' };
    expect(await registrationState(db(), env)).toEqual({ open: true, needsCode: false });
    const results = await Promise.allSettled([registerOrganization(db(), input('a@example.test'), env), registerOrganization(db(), input('b@example.test'), env)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { code: 'registration_closed' } });
    expect(await db().select().from(tenants)).toHaveLength(1);
    expect(await registrationState(db(), env)).toEqual({ open: false, needsCode: false });
  });

  it('code: closed without a configured code; wrong codes are counted and rate-limited', async () => {
    await expect(registerOrganization(db(), input('a@example.test', CODE), { REGISTRATION_MODE: 'code' })).rejects.toMatchObject({ code: 'registration_closed' });
    const env = { REGISTRATION_MODE: 'code', REGISTRATION_CODE: CODE };
    expect(await registrationState(db(), env)).toEqual({ open: true, needsCode: true });
    await expect(registerOrganization(db(), input('a@example.test'), env)).rejects.toMatchObject({ code: 'invalid_code' });
    await expect(registerOrganization(db(), input('a@example.test', 'salah'), env)).rejects.toMatchObject({ code: 'invalid_code' });
    expect(await db().select().from(loginAttempts).where(eq(loginAttempts.email, REGISTRATION_CODE_KEY))).toHaveLength(1);
    const { tenant } = await registerOrganization(db(), input('a@example.test', CODE), env);
    expect(tenant.id).toBeTruthy();
    for (let i = 1; i < RATE_LIMIT.maxFailures; i++) await registerOrganization(db(), input(`x${i}@example.test`, 'salah'), env).catch(() => {});
    await expect(registerOrganization(db(), input('b@example.test', CODE), env)).rejects.toMatchObject({ code: 'rate_limited' });
  });

  it('open: anyone, as before', async () => {
    await registerOrganization(db(), input('a@example.test'), {});
    await registerOrganization(db(), input('b@example.test'), { REGISTRATION_MODE: 'open' });
    expect(await db().select().from(tenants)).toHaveLength(2);
  });
});
