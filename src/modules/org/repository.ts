import { and, asc, count, eq, sql } from 'drizzle-orm';
import { getDb, type Database } from '@/db/client';
import { categories, departments, documents, folderGrants, folders, tenants, users } from '@/db/schema';
import { msg } from '@/i18n/translate';
import { DomainError, NotFoundError, assertAdmin, isUniqueViolation, type TenantContext } from '@/modules/shared/policy';
import { audit, type Executor } from '@/modules/shared/repository';
import { defaultCategoryRows } from './defaults';
import type { CategoryInput, DepartmentInput, SettingsInput } from './schema';

/** Creates the default categories for a new organisation (inside the registration transaction). */
export async function provisionTenant(tx: Executor, tenantId: string): Promise<void> {
  await tx.insert(categories).values(defaultCategoryRows(tenantId)).onConflictDoNothing();
}

/**
 * Organisation master data (DMS-FR-004, 006, 026). Everyone reads departments and active categories (pickers, filters);
 * only owner/admin write (PRD §9).
 */
export function orgRepo(db: Database = getDb()) {
  const unique = (message: string) => (err: unknown) => { if (isUniqueViolation(err)) throw new DomainError(message); throw err; };

  return {
    // ---- departments -------------------------------------------------------------------------------------------
    async departments(ctx: TenantContext) {
      return db.select({
        id: departments.id, name: departments.name, fromHr: sql<boolean>`${departments.sourceKey} is not null`,
        userCount: sql<number>`(select count(*)::int from ${users} u where u.tenant_id = "departments"."tenant_id" and u.department_id = "departments"."id" and u.is_active)`.mapWith(Number),
        folderCount: sql<number>`(select count(*)::int from ${folders} f where f.tenant_id = "departments"."tenant_id" and f.department_id = "departments"."id")`.mapWith(Number),
      }).from(departments).where(eq(departments.tenantId, ctx.tenantId)).orderBy(asc(departments.name));
    },
    async departmentOptions(ctx: TenantContext) {
      return db.select({ id: departments.id, name: departments.name }).from(departments).where(eq(departments.tenantId, ctx.tenantId)).orderBy(asc(departments.name));
    },
    async createDepartment(ctx: TenantContext, input: DepartmentInput) {
      assertAdmin(ctx);
      return db.transaction(async (tx) => {
        const [row] = await tx.insert(departments).values({ tenantId: ctx.tenantId, name: input.name }).returning();
        await audit(tx, ctx, 'department.create', 'org', row!.id, { name: row!.name });
        return row!;
      }).catch(unique(msg('Nama departemen sudah dipakai.')));
    },
    async updateDepartment(ctx: TenantContext, id: string, input: DepartmentInput) {
      assertAdmin(ctx);
      await db.transaction(async (tx) => {
        const [current] = await tx.select({ sourceKey: departments.sourceKey }).from(departments).where(and(eq(departments.tenantId, ctx.tenantId), eq(departments.id, id))).limit(1);
        if (!current) throw new NotFoundError(msg('departemen'));
        // PRS-ARC-002 A4: names of departments mirrored from HebatAI HR are changed there.
        if (current.sourceKey) throw new DomainError(msg('Departemen ini berasal dari HebatAI HR. Ubah namanya di HebatAI HR.'));
        const [row] = await tx.update(departments).set({ name: input.name }).where(and(eq(departments.tenantId, ctx.tenantId), eq(departments.id, id))).returning();
        if (!row) throw new NotFoundError(msg('departemen'));
        await audit(tx, ctx, 'department.update', 'org', id, { name: row.name });
      }).catch(unique(msg('Nama departemen sudah dipakai.')));
    },
    /** A department still used by users, folders, grants or documents cannot be deleted. */
    async removeDepartment(ctx: TenantContext, id: string) {
      assertAdmin(ctx);
      const used = async (table: typeof users | typeof folders | typeof folderGrants | typeof documents) => {
        const [row] = await db.select({ n: count() }).from(table).where(and(eq(table.tenantId, ctx.tenantId), eq(table.departmentId, id)));
        return row?.n ?? 0;
      };
      const n = (await used(users)) + (await used(folders)) + (await used(folderGrants)) + (await used(documents));
      if (n > 0) throw new DomainError(msg('Departemen masih dipakai oleh pengguna, folder, atau dokumen.'));
      await db.transaction(async (tx) => {
        const [row] = await tx.delete(departments).where(and(eq(departments.tenantId, ctx.tenantId), eq(departments.id, id))).returning();
        if (!row) throw new NotFoundError(msg('departemen'));
        await audit(tx, ctx, 'department.delete', 'org', id, { name: row.name });
      });
    },

    // ---- categories (DMS-FR-006) -------------------------------------------------------------------------------
    async categories(ctx: TenantContext) {
      return db.select({
        id: categories.id, code: categories.code, name: categories.name, isActive: categories.isActive,
        documentCount: sql<number>`(select count(*)::int from ${documents} d where d.tenant_id = "categories"."tenant_id" and d.category_id = "categories"."id" and d.deleted_at is null)`.mapWith(Number),
      }).from(categories).where(eq(categories.tenantId, ctx.tenantId)).orderBy(sql`${categories.isActive} desc`, asc(categories.name));
    },
    async categoryOptions(ctx: TenantContext) {
      return db.select({ id: categories.id, code: categories.code, name: categories.name }).from(categories)
        .where(and(eq(categories.tenantId, ctx.tenantId), eq(categories.isActive, true))).orderBy(asc(categories.name));
    },
    async createCategory(ctx: TenantContext, input: CategoryInput) {
      assertAdmin(ctx);
      return db.transaction(async (tx) => {
        const [row] = await tx.insert(categories).values({ tenantId: ctx.tenantId, ...input }).returning();
        await audit(tx, ctx, 'category.create', 'org', row!.id, { code: row!.code, name: row!.name });
        return row!;
      }).catch(unique(msg('Kode atau nama kategori sudah dipakai.')));
    },
    /** The code is part of existing document numbers, so it cannot change once a document uses the category. */
    async updateCategory(ctx: TenantContext, id: string, input: CategoryInput) {
      assertAdmin(ctx);
      await db.transaction(async (tx) => {
        const [current] = await tx.select({ code: categories.code }).from(categories).where(and(eq(categories.tenantId, ctx.tenantId), eq(categories.id, id))).for('update');
        if (!current) throw new NotFoundError(msg('kategori'));
        if (current.code !== input.code) {
          const [used] = await tx.select({ n: count() }).from(documents).where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.categoryId, id)));
          if ((used?.n ?? 0) > 0) throw new DomainError(msg('Kode kategori tidak bisa diubah karena sudah dipakai nomor dokumen.'));
        }
        const [row] = await tx.update(categories).set(input).where(and(eq(categories.tenantId, ctx.tenantId), eq(categories.id, id))).returning();
        await audit(tx, ctx, 'category.update', 'org', id, { code: row!.code, name: row!.name, isActive: row!.isActive });
      }).catch(unique(msg('Kode atau nama kategori sudah dipakai.')));
    },
    async removeCategory(ctx: TenantContext, id: string) {
      assertAdmin(ctx);
      const [used] = await db.select({ n: count() }).from(documents).where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.categoryId, id)));
      if ((used?.n ?? 0) > 0) throw new DomainError(msg('Kategori yang sudah dipakai dokumen tidak dapat dihapus; nonaktifkan saja.'));
      await db.transaction(async (tx) => {
        const [row] = await tx.delete(categories).where(and(eq(categories.tenantId, ctx.tenantId), eq(categories.id, id))).returning();
        if (!row) throw new NotFoundError(msg('kategori'));
        await audit(tx, ctx, 'category.delete', 'org', id, { code: row.code, name: row.name });
      });
    },

    // ---- organisation settings (DMS-FR-026) --------------------------------------------------------------------
    async settings(ctx: TenantContext) {
      const [row] = await db.select({ name: tenants.name, maxFileMb: tenants.maxFileMb, storageQuotaMb: tenants.storageQuotaMb })
        .from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1);
      if (!row) throw new NotFoundError(msg('organisasi'));
      return row;
    },
    async updateSettings(ctx: TenantContext, input: SettingsInput) {
      assertAdmin(ctx);
      const before = await this.settings(ctx);
      const changed = Object.fromEntries(Object.entries(input).filter(([k, v]) => before[k as keyof SettingsInput] !== v)
        .map(([k, v]) => [k, { from: before[k as keyof SettingsInput], to: v }]));
      if (Object.keys(changed).length === 0) return;
      await db.transaction(async (tx) => {
        await tx.update(tenants).set(input).where(eq(tenants.id, ctx.tenantId));
        await audit(tx, ctx, 'tenant.settings_change', 'tenant', ctx.tenantId, changed);
      });
    },
  };
}
