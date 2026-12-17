import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, type Database } from '@/db/client';
import { departments, documents, folderGrants, folders, integrationTokens, tenants, users } from '@/db/schema';
import { msg } from '@/i18n/translate';
import { documentsRepo } from '@/modules/documents/repository';
import { documentSearchParams } from '@/modules/documents/schema';
import { DomainError, ForbiddenError, NotFoundError, type TenantContext } from '@/modules/shared/policy';
import { audit } from '@/modules/shared/repository';

const PREFIX = 'dms_';
export const hashToken = (raw: string) => createHash('sha256').update(raw).digest('hex');
const assertOwner = (ctx: TenantContext) => {
  if (ctx.role !== 'owner') throw new ForbiddenError(msg('Hanya Pemilik yang dapat mengelola integrasi.'));
};

/**
 * Integration tokens (PRS-ARC-002, same pattern as D-038/D-042). The owner creates one per connected HebatAI app; the raw
 * value is shown once and only its SHA-256 hash is stored. `resolve` is the only lookup by token and never returns revoked tokens.
 */
export function tokensRepo(db: Database = getDb()) {
  return {
    async list(ctx: TenantContext) {
      assertOwner(ctx);
      return db.select({
        id: integrationTokens.id, name: integrationTokens.name, tokenPrefix: integrationTokens.tokenPrefix, createdAt: integrationTokens.createdAt,
        lastUsedAt: integrationTokens.lastUsedAt, revokedAt: integrationTokens.revokedAt, creatorName: users.name,
      }).from(integrationTokens).innerJoin(users, and(eq(users.tenantId, integrationTokens.tenantId), eq(users.id, integrationTokens.createdBy)))
        .where(eq(integrationTokens.tenantId, ctx.tenantId)).orderBy(desc(integrationTokens.createdAt));
    },

    /** Returns the raw token. It is never stored, logged or shown again. */
    async create(ctx: TenantContext, name: string) {
      assertOwner(ctx);
      const raw = PREFIX + randomBytes(32).toString('base64url');
      await db.transaction(async (tx) => {
        const [row] = await tx.insert(integrationTokens).values({ tenantId: ctx.tenantId, name, tokenHash: hashToken(raw), tokenPrefix: raw.slice(0, 12), createdBy: ctx.userId }).returning({ id: integrationTokens.id });
        await audit(tx, ctx, 'integration.token_create', 'integration', row!.id, { name });
      });
      return raw;
    },

    async revoke(ctx: TenantContext, id: string) {
      assertOwner(ctx);
      await db.transaction(async (tx) => {
        const [row] = await tx.select().from(integrationTokens).where(and(eq(integrationTokens.tenantId, ctx.tenantId), eq(integrationTokens.id, id))).limit(1);
        if (!row) throw new NotFoundError(msg('token integrasi'));
        if (row.revokedAt) throw new DomainError(msg('Token ini sudah dicabut.'));
        await tx.update(integrationTokens).set({ revokedAt: new Date() }).where(and(eq(integrationTokens.tenantId, ctx.tenantId), eq(integrationTokens.id, id)));
        await audit(tx, ctx, 'integration.token_revoke', 'integration', id, { name: row.name });
      });
    },

    /** Bearer token -> tenant and the token's creator. Null for unknown or revoked tokens. */
    async resolve(raw: string) {
      if (!raw.startsWith(PREFIX) || raw.length > 100) return null;
      const [row] = await db.select({ id: integrationTokens.id, tenantId: integrationTokens.tenantId, createdBy: integrationTokens.createdBy, tenantName: tenants.name })
        .from(integrationTokens).innerJoin(tenants, eq(tenants.id, integrationTokens.tenantId))
        .where(and(eq(integrationTokens.tokenHash, hashToken(raw)), isNull(integrationTokens.revokedAt))).limit(1);
      if (!row) return null;
      await db.update(integrationTokens).set({ lastUsedAt: new Date() }).where(eq(integrationTokens.id, row.id));
      return row;
    },
  };
}

const unauthorized = { status: 401, body: { error: 'unauthorized', message: 'Invalid or revoked integration token.' } } as const;
const invalidPayload = (e: z.ZodError) => ({ status: 400, body: { error: 'invalid_payload', message: e.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') } });

const searchQuery = z.object({ q: z.string().trim().max(120).default(''), asEmail: z.email().max(200).transform((v) => v.toLowerCase()), limit: z.number().int().min(1).max(20).default(10) });

/**
 * PRS-ARC-002 C4: another HebatAI app (CRM, Procurement, HR) searches documents to link, on behalf of its signed-in user.
 * The user is matched by email to an active Documents user of the token's organisation, and the search runs with
 * that user's access (the same rules as the Documents search page). Without an account here: no results.
 */
export async function integrationSearch(bearer: string | null, payload: unknown, db: Database = getDb()) {
  const token = bearer ? await tokensRepo(db).resolve(bearer) : null;
  if (!token) return unauthorized;
  const parsed = searchQuery.safeParse(payload);
  if (!parsed.success) return invalidPayload(parsed.error);
  const { q, asEmail, limit } = parsed.data;
  const [user] = await db.select({ id: users.id, role: users.role }).from(users)
    .where(and(eq(users.tenantId, token.tenantId), sql`lower(${users.email}) = ${asEmail}`, eq(users.isActive, true))).limit(1);
  if (!user) return { status: 200, body: { results: [], reason: 'no_account' } };
  const ctx: TenantContext = { tenantId: token.tenantId, userId: user.id, role: user.role };
  const { rows } = await documentsRepo(db).search(ctx, documentSearchParams.parse({ q: q || undefined, page: '1' }), limit);
  return {
    status: 200,
    body: { results: rows.map((r) => ({ id: r.id, number: r.number, title: r.title, category: r.categoryName, confidentiality: r.confidentiality, status: r.status, updatedAt: r.updatedAt.toISOString() })) },
  };
}

const departmentsSnapshot = z.object({ departments: z.array(z.object({ ref: z.uuid(), name: z.string().trim().min(1).max(120) })).max(2000) });

/**
 * PRS-ARC-002 A4: departments from HebatAI HR (full snapshot). Matched by HR id, then by name (a local department with
 * the same name is linked); renamed here when renamed in HR. A department HR no longer has is deleted when unused,
 * otherwise kept as a local department.
 */
export async function receiveHrDepartments(bearer: string | null, payload: unknown, db: Database = getDb()) {
  const token = bearer ? await tokensRepo(db).resolve(bearer) : null;
  if (!token) return unauthorized;
  const parsed = departmentsSnapshot.safeParse(payload);
  if (!parsed.success) return invalidPayload(parsed.error);
  const tenantId = token.tenantId;
  const ctx: TenantContext = { tenantId, userId: token.createdBy, role: 'owner' };
  const counts = { created: 0, renamed: 0, linked: 0, removed: 0, detached: 0 };
  await db.transaction(async (tx) => {
    await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, tenantId)).for('update');
    const existing = await tx.select({ id: departments.id, name: departments.name, sourceKey: departments.sourceKey }).from(departments).where(eq(departments.tenantId, tenantId));
    const nameTaken = (name: string, exceptId?: string) => existing.some((d) => d.id !== exceptId && d.name.toLowerCase() === name.toLowerCase());
    const freeName = (name: string, exceptId?: string) => { let n = name; for (let i = 2; nameTaken(n, exceptId); i++) n = `${name.slice(0, 110)} (HR ${i})`; return n; };
    const seen = new Set<string>();
    for (const d of parsed.data.departments) {
      const key = `hr-department:${d.ref}`;
      seen.add(key);
      const mine = existing.find((x) => x.sourceKey === key);
      if (mine) {
        if (mine.name !== d.name) {
          const name = freeName(d.name, mine.id);
          await tx.update(departments).set({ name, updatedAt: new Date() }).where(and(eq(departments.tenantId, tenantId), eq(departments.id, mine.id)));
          mine.name = name; counts.renamed++;
        }
        continue;
      }
      const local = existing.find((x) => !x.sourceKey && x.name.toLowerCase() === d.name.toLowerCase());
      if (local) {
        await tx.update(departments).set({ sourceKey: key, updatedAt: new Date() }).where(and(eq(departments.tenantId, tenantId), eq(departments.id, local.id)));
        local.sourceKey = key; counts.linked++;
        continue;
      }
      const name = freeName(d.name);
      const [row] = await tx.insert(departments).values({ tenantId, name, sourceKey: key }).returning({ id: departments.id });
      existing.push({ id: row!.id, name, sourceKey: key }); counts.created++;
    }
    for (const d of existing.filter((x) => x.sourceKey?.startsWith('hr-department:') && !seen.has(x.sourceKey))) {
      const inUse = await tx.execute(sql`select 1 from ${users} where tenant_id = ${tenantId} and department_id = ${d.id}
        union all select 1 from ${folders} where tenant_id = ${tenantId} and department_id = ${d.id}
        union all select 1 from ${folderGrants} where tenant_id = ${tenantId} and department_id = ${d.id}
        union all select 1 from ${documents} where tenant_id = ${tenantId} and department_id = ${d.id} limit 1`);
      if (inUse.rows.length) { await tx.update(departments).set({ sourceKey: null }).where(eq(departments.id, d.id)); counts.detached++; }
      else { await tx.delete(departments).where(eq(departments.id, d.id)); counts.removed++; }
    }
    if (Object.values(counts).some((n) => n > 0)) await audit(tx, ctx, 'department.sync', 'org', null, { source: 'HebatAI HR', ...counts });
  });
  return { status: 200, body: counts };
}
