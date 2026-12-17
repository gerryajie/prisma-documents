import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { and, count, eq, gt, sql } from 'drizzle-orm';
import type { Database } from '@/db/client';
import { auditEvents, loginAttempts, sessions, tenants, users } from '@/db/schema';
import { provisionTenant } from '@/modules/org/repository';
import { msg } from '@/i18n/translate';
import { codeMatches, hasOrganization, registrationCode, registrationMode } from './registration';
import { ssoEnabled } from './sso-config';

/*
 * Auth core (ADR-0002 §3, CRM-FR-001..003). Pure functions over a Database handle so they are testable
 * against the local *_test DB; cookies are handled by the server actions.
 */

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const RATE_LIMIT = { maxFailures: 5, windowMs: 15 * 60 * 1000 };
const BCRYPT_COST = 12;
// Pre-computed hash so unknown emails cost the same time as wrong passwords (no user enumeration by timing).
const DUMMY_HASH = bcrypt.hashSync('prisma-documents-dummy-password', BCRYPT_COST);

export const normalizeEmail = (email: string) => email.trim().toLowerCase();
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const hashPassword = (password: string) => bcrypt.hash(password, BCRYPT_COST);

export class AuthError extends Error {
  constructor(public readonly code: 'invalid_credentials' | 'rate_limited' | 'inactive' | 'email_taken' | 'wrong_password' | 'registration_closed' | 'invalid_code' | 'pcn_account', message: string) {
    super(message);
  }
}

export interface SessionUser {
  userId: string; tenantId: string; tenantName: string; name: string; email: string;
  role: 'owner' | 'admin' | 'manager' | 'staff'; mustChangePassword: boolean;
  /** Akun HebatAI link (PRS-ARC-003); null for local accounts. */
  pcnAccountId: string | null; pcnTenantId: string | null; ssoCheckedAt: Date | null;
}

/** CRM-FR-001: creates the organization (tenant) and its owner in one transaction. */
const REGISTRATION_CLOSED = msg('Pendaftaran organisasi baru ditutup. Hubungi admin organisasi Anda.');
/** Failed registration codes are counted like failed logins, under one key for the whole server. */
export const REGISTRATION_CODE_KEY = '#registration-code';

export async function registerOrganization(
  db: Database, input: { organization: string; name: string; email: string; password: string; code?: string },
  env: Record<string, string | undefined> = process.env,
) {
  // PRS-ARC-002 A1: REGISTRATION_MODE decides who may create an organisation (see ./registration).
  const mode = registrationMode(env);
  if (mode === 'closed' || (mode === 'code' && !registrationCode(env))) throw new AuthError('registration_closed', REGISTRATION_CLOSED);
  if (mode === 'code') {
    if (!input.code?.trim()) throw new AuthError('invalid_code', msg('Kode pendaftaran wajib diisi.'));
    if (await isRateLimited(db, REGISTRATION_CODE_KEY)) throw new AuthError('rate_limited', msg('Terlalu banyak percobaan. Coba lagi dalam 15 menit.'));
    if (!codeMatches(input.code, env)) {
      await db.insert(loginAttempts).values({ email: REGISTRATION_CODE_KEY, success: false });
      throw new AuthError('invalid_code', msg('Kode pendaftaran salah.'));
    }
  }
  const email = normalizeEmail(input.email);
  const passwordHash = await hashPassword(input.password);
  try {
    return await db.transaction(async (tx) => {
      if (mode === 'first') {
        // Single-tenant set-up: one registration at a time, and only while no organisation exists.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext('prisma:register:first'))`);
        if (await hasOrganization(tx)) throw new AuthError('registration_closed', REGISTRATION_CLOSED);
      }
      const [tenant] = await tx.insert(tenants).values({ name: input.organization.trim() }).returning();
      const [owner] = await tx.insert(users).values({ tenantId: tenant!.id, email, name: input.name.trim(), passwordHash, role: 'owner' }).returning();
      await tx.insert(auditEvents).values({ tenantId: tenant!.id, actorId: owner!.id, action: 'organization.create', entityType: 'tenant', entityId: tenant!.id });
      await provisionTenant(tx, tenant!.id); // default document categories (DMS-FR-006)
      return { tenant: tenant!, owner: owner! };
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AuthError('email_taken', msg('Email sudah terdaftar.'));
    throw err;
  }
}

export async function isRateLimited(db: Database, email: string, now = new Date()): Promise<boolean> {
  const since = new Date(now.getTime() - RATE_LIMIT.windowMs);
  const [row] = await db.select({ n: count() }).from(loginAttempts)
    .where(and(eq(loginAttempts.email, normalizeEmail(email)), eq(loginAttempts.success, false), gt(loginAttempts.createdAt, since)));
  return (row?.n ?? 0) >= RATE_LIMIT.maxFailures;
}

/** Verifies credentials with rate limiting. Returns the user id + tenant on success. */
export async function authenticate(db: Database, emailInput: string, password: string) {
  const email = normalizeEmail(emailInput);
  if (await isRateLimited(db, email)) throw new AuthError('rate_limited', msg('Terlalu banyak percobaan masuk. Coba lagi dalam 15 menit.'));
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  await db.insert(loginAttempts).values({ email, success: Boolean(user && ok) });
  if (!user || !ok) throw new AuthError('invalid_credentials', msg('Email atau password salah.'));
  if (!user.isActive) throw new AuthError('inactive', msg('Akun Anda dinonaktifkan. Hubungi admin organisasi.'));
  // An account linked to Akun HebatAI signs in at HebatAI (its password and optional two-step verification), never with a
  // password kept here: otherwise a password reset by an admin of this app would bypass HebatAI.
  if (user.pcnAccountId && ssoEnabled()) throw new AuthError('pcn_account', msg('Akun ini masuk lewat Akun HebatAI. Gunakan tombol "Masuk dengan Akun HebatAI".'));
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  return { userId: user.id, tenantId: user.tenantId };
}

/** Creates a session and returns the RAW token (only ever stored in the cookie). */
export async function createSession(db: Database, userId: string, tenantId: string, now = new Date()): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  await db.insert(sessions).values({ tokenHash: hashToken(token), userId, tenantId, expiresAt });
  return { token, expiresAt };
}

/** Resolves a raw session token to the user; expired sessions and inactive users resolve to null. */
export async function resolveSession(db: Database, token: string, now = new Date()): Promise<SessionUser | null> {
  const [row] = await db.select({
    userId: users.id, tenantId: users.tenantId, tenantName: tenants.name, name: users.name, email: users.email,
    role: users.role, mustChangePassword: users.mustChangePassword, isActive: users.isActive,
    pcnAccountId: users.pcnAccountId, pcnTenantId: tenants.pcnTenantId, ssoCheckedAt: sessions.ssoCheckedAt,
    sessionTenant: sessions.tenantId, expiresAt: sessions.expiresAt,
  }).from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(tenants, eq(tenants.id, users.tenantId))
    .where(eq(sessions.tokenHash, hashToken(token))).limit(1);
  if (!row || !row.isActive || row.expiresAt <= now || row.sessionTenant !== row.tenantId) return null;
  const { isActive: _a, sessionTenant: _s, expiresAt: _e, ...user } = row;
  return user;
}

export async function deleteSession(db: Database, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

/** CRM-FR-002: change password; clears the first-login flag and revokes the user's other sessions. */
export async function changePassword(db: Database, userId: string, current: string, next: string, keepToken?: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user || !(await bcrypt.compare(current, user.passwordHash))) throw new AuthError('wrong_password', msg('Password saat ini salah.'));
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash: await hashPassword(next), mustChangePassword: false }).where(eq(users.id, userId));
    const others = await tx.select({ tokenHash: sessions.tokenHash }).from(sessions).where(eq(sessions.userId, userId));
    const keep = keepToken ? hashToken(keepToken) : undefined;
    for (const s of others) if (s.tokenHash !== keep) await tx.delete(sessions).where(eq(sessions.tokenHash, s.tokenHash));
    await tx.insert(auditEvents).values({ tenantId: user.tenantId, actorId: userId, action: 'user.password_change', entityType: 'user', entityId: userId });
  });
}

function isUniqueViolation(err: unknown): boolean {
  const code = (err as { code?: string; cause?: { code?: string } })?.code ?? (err as { cause?: { code?: string } })?.cause?.code;
  return code === '23505';
}
