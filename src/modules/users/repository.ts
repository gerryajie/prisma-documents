import { randomInt } from 'node:crypto';
import { and, asc, desc, eq } from 'drizzle-orm';
import { getDb, type Database } from '@/db/client';
import { sessions, users } from '@/db/schema';
import { hashPassword } from '@/modules/auth/service';
import { DomainError, ForbiddenError, NotFoundError, canManageUsers, type TenantContext } from '@/modules/shared/policy';
import { audit } from '@/modules/shared/repository';
import { canManageTarget, grantableRoles, type AssignableRole, type UserInput } from './schema';
import { msg } from '@/i18n/translate';

// No look-alike characters (0/O, 1/l/I) so the password can be read out or typed from a screen.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
/** Temporary password (CRM-FR-002): 12 chars ≈ 70 bits, shown once, must be changed at first login. */
export function generateTempPassword(length = 12): string {
  let out = '';
  for (let i = 0; i < length; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}

function assertManager(ctx: TenantContext) {
  if (!canManageUsers(ctx)) throw new ForbiddenError(msg('Hanya Pemilik dan Admin yang dapat mengelola pengguna.'));
}

function assertGrantable(ctx: TenantContext, role: AssignableRole) {
  if (!grantableRoles(ctx).includes(role)) throw new ForbiddenError(msg('Hanya Pemilik yang dapat memberikan peran Admin.'));
}

const isUniqueViolation = (err: unknown) => {
  const e = err as { code?: string; cause?: { code?: string } };
  return (e?.code ?? e?.cause?.code) === '23505';
};

/**
 * Users management (CRM-FR-003). Owner/admin only; every query is scoped by ctx.tenantId.
 * Temporary passwords are returned to the caller once and never stored in plain text or written to the audit log.
 */
export function usersRepo(db: Database = getDb()) {
  async function getTarget(ctx: TenantContext, id: string) {
    const [row] = await db.select({ id: users.id, role: users.role, isActive: users.isActive, name: users.name })
      .from(users).where(and(eq(users.tenantId, ctx.tenantId), eq(users.id, id))).limit(1);
    if (!row) throw new NotFoundError(msg('pengguna'));
    if (!canManageTarget(ctx, row)) {
      throw new ForbiddenError(row.id === ctx.userId ? msg('Anda tidak dapat mengubah akun Anda sendiri di sini.') : msg('Anda tidak memiliki izin untuk mengelola pengguna ini.'));
    }
    return row;
  }

  return {
    async list(ctx: TenantContext) {
      assertManager(ctx);
      return db.select({ id: users.id, name: users.name, email: users.email, role: users.role, isActive: users.isActive, mustChangePassword: users.mustChangePassword, lastLoginAt: users.lastLoginAt, createdAt: users.createdAt })
        .from(users).where(eq(users.tenantId, ctx.tenantId)).orderBy(desc(users.isActive), asc(users.name));
    },

    async create(ctx: TenantContext, input: UserInput) {
      assertManager(ctx);
      assertGrantable(ctx, input.role);
      const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.email, input.email)).limit(1);
      if (taken) throw new DomainError(msg('Email sudah dipakai oleh akun lain.'));
      const tempPassword = generateTempPassword();
      try {
        const user = await db.transaction(async (tx) => {
          const [row] = await tx.insert(users).values({
            tenantId: ctx.tenantId, name: input.name, email: input.email, role: input.role,
            passwordHash: await hashPassword(tempPassword), mustChangePassword: true,
          }).returning({ id: users.id, name: users.name, email: users.email, role: users.role });
          await audit(tx, ctx, 'user.create', 'user', row!.id, { name: row!.name, role: row!.role });
          return row!;
        });
        return { user, tempPassword };
      } catch (err) {
        if (isUniqueViolation(err)) throw new DomainError(msg('Email sudah dipakai oleh akun lain.'));
        throw err;
      }
    },

    async changeRole(ctx: TenantContext, id: string, role: AssignableRole) {
      assertManager(ctx);
      const target = await getTarget(ctx, id);
      assertGrantable(ctx, role);
      if (target.role === role) return;
      await db.transaction(async (tx) => {
        await tx.update(users).set({ role }).where(and(eq(users.tenantId, ctx.tenantId), eq(users.id, id)));
        await audit(tx, ctx, 'user.role_change', 'user', id, { name: target.name, from: target.role, to: role });
      });
    },

    /** Deactivation revokes all of the user's sessions immediately; their records keep them as owner. */
    async setActive(ctx: TenantContext, id: string, active: boolean) {
      assertManager(ctx);
      const target = await getTarget(ctx, id);
      if (target.isActive === active) return;
      await db.transaction(async (tx) => {
        await tx.update(users).set({ isActive: active }).where(and(eq(users.tenantId, ctx.tenantId), eq(users.id, id)));
        if (!active) await tx.delete(sessions).where(eq(sessions.userId, id));
        await audit(tx, ctx, active ? 'user.reactivate' : 'user.deactivate', 'user', id, { name: target.name });
      });
    },

    /** Issues a new temporary password, forces a change at next login and signs the user out everywhere. */
    async resetPassword(ctx: TenantContext, id: string) {
      assertManager(ctx);
      const target = await getTarget(ctx, id);
      if (!target.isActive) throw new DomainError(msg('Aktifkan pengguna terlebih dahulu.'));
      const tempPassword = generateTempPassword();
      await db.transaction(async (tx) => {
        await tx.update(users).set({ passwordHash: await hashPassword(tempPassword), mustChangePassword: true })
          .where(and(eq(users.tenantId, ctx.tenantId), eq(users.id, id)));
        await tx.delete(sessions).where(eq(sessions.userId, id));
        await audit(tx, ctx, 'user.password_reset', 'user', id, { name: target.name });
      });
      return { tempPassword };
    },
  };
}
