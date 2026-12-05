import { z } from 'zod';
import { fill, msg, type Vars } from '@/i18n/translate';

/**
 * Shared domain rules (ADR-0002 §2, PRD §9). TenantContext ALWAYS comes from the server session
 * (requireTenantContext), never from client input.
 */
export type Role = 'owner' | 'admin' | 'manager' | 'staff';
export interface TenantContext { tenantId: string; userId: string; role: Role }

/**
 * Expected, user-facing errors. `message` is the Indonesian text (logs, tests); `source` + `vars` let server actions
 * translate it for the user's language (CRM-D-020). String vars are translated too (e.g. the entity name).
 */
export class AppError extends Error {
  constructor(readonly source: string, readonly vars?: Vars) { super(fill(source, vars)); }
}
/** `what` is a lower-case noun source (msg('kontak')) so the sentence reads naturally in every language. */
export class NotFoundError extends AppError {
  constructor(what?: string) { if (what) super(msg('Data {what} tidak ditemukan.'), { what }); else super(msg('Data tidak ditemukan.')); }
}
export class ForbiddenError extends AppError { constructor(message: string = msg('Anda tidak memiliki izin untuk tindakan ini.'), vars?: Vars) { super(message, vars); } }
export class DomainError extends AppError {}

/**
 * PRS-PRD-DMS-001 §9 (tenant level): owner and admin see every folder and document, including confidential ones, and
 * manage users, departments, categories and settings. Managers and staff see what folder grants allow (module
 * `access`). Nobody approves a version they uploaded.
 */
export const isAdmin = (ctx: TenantContext) => ctx.role === 'owner' || ctx.role === 'admin';
export const isOwner = (ctx: TenantContext) => ctx.role === 'owner';
export function assertAdmin(ctx: TenantContext): void {
  if (!isAdmin(ctx)) throw new ForbiddenError(msg('Hanya Admin atau Pemilik yang dapat melakukan tindakan ini.'));
}
export function assertOwner(ctx: TenantContext): void {
  if (!isOwner(ctx)) throw new ForbiddenError(msg('Hanya Pemilik yang dapat melakukan tindakan ini.'));
}
export const canManageUsers = (ctx: TenantContext) => ctx.role === 'owner' || ctx.role === 'admin';

// ---- list params (search, filter, pagination via URL) -------------------------
export const PAGE_SIZE = 20;
export const listParams = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1).default(1),
});
export const pageOffset = (page: number) => (page - 1) * PAGE_SIZE;

/** Escapes LIKE wildcards so user search text is matched literally. */
export const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** Optional text input: empty string -> null. */
export const optionalText = (max: number) => z.string().trim().max(max).transform((v) => (v === '' ? null : v)).nullable().optional();
export const optionalEmail = z.union([z.literal(''), z.email(msg('Email tidak valid.')).max(200)]).transform((v) => (v === '' ? null : v.toLowerCase())).nullable().optional();
export const optionalAmount = z.union([z.literal(''), z.coerce.number().int(msg('Harus bilangan bulat.')).min(0, msg('Tidak boleh negatif.')).max(1e15)])
  .transform((v) => (v === '' ? null : v)).nullable().optional();
export const optionalUuid = z.union([z.literal(''), z.uuid()]).transform((v) => (v === '' ? null : v)).nullable().optional();

/** Postgres unique-constraint violation (23505), also when wrapped by the driver. */
export function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return (e?.code ?? e?.cause?.code) === '23505';
}
/** Integer >= 0 with a required value (quantities, minimum stock). */
export const wholeNumber = (max = 1_000_000_000) => z.coerce.number().int(msg('Harus bilangan bulat.')).min(0, msg('Tidak boleh negatif.')).max(max);
/** IDR amount: empty or missing -> 0. */
export const amount = z.preprocess((v) => (v === undefined || v === null || v === '' ? 0 : v),
  z.coerce.number().int(msg('Harus bilangan bulat.')).min(0, msg('Tidak boleh negatif.')).max(1e15));
