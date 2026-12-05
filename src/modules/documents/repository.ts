import { createHash, randomUUID } from 'node:crypto';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { getDb, type Database } from '@/db/client';
import {
  categories, departments, documentCounters, documentGrants, documentTags, documentTexts, documentVersions, documents, tenants, users,
} from '@/db/schema';
import { msg } from '@/i18n/translate';
import { documentLevel, versionVisible, type Level } from '@/modules/access/policy';
import { accessRepo, visibleDocumentsSql, type AccessScope } from '@/modules/access/repository';
import { extractText } from '@/modules/files/extract';
import { MIME, extensionAllowed, safeFileName, sniff } from '@/modules/files/sniff';
import { deleteObject, keyBelongsTo, readObject } from '@/modules/files/storage';
import { DomainError, NotFoundError, type TenantContext } from '@/modules/shared/policy';
import { audit } from '@/modules/shared/repository';
import { documentStatus, type NewDocumentInput } from './schema';

const MB = 1024 * 1024;
const jakartaYear = () => Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Asia/Jakarta' }).format(new Date()));

/** The folder's owning department: the nearest folder on the path with one (DMS-D-010). */
function owningDepartment(scope: AccessScope, folderId: string): string | null {
  for (let p: string | null = folderId; p; p = scope.folders.get(p)?.parentId ?? null) {
    const d = scope.folders.get(p)?.departmentId;
    if (d) return d;
  }
  return null;
}

/**
 * Documents and their files (DMS-FR-007/008/013). Every read and write is decided by the access policy
 * (`documentLevel`, `visibleDocumentsSql`); documents the caller may not see behave as non-existent.
 */
export function documentsRepo(db: Database = getDb()) {
  const access = accessRepo(db);

  async function limits(ctx: TenantContext) {
    const [t] = await db.select({ maxFileMb: tenants.maxFileMb, storageQuotaMb: tenants.storageQuotaMb }).from(tenants).where(eq(tenants.id, ctx.tenantId));
    const [used] = await db.select({ bytes: sql<number>`coalesce(sum(${documentVersions.sizeBytes}), 0)`.mapWith(Number) }).from(documentVersions)
      .where(eq(documentVersions.tenantId, ctx.tenantId));
    return { maxBytes: t!.maxFileMb * MB, quotaBytes: t!.storageQuotaMb * MB, usedBytes: used?.bytes ?? 0 };
  }
  function checkSize(l: Awaited<ReturnType<typeof limits>>, size: number) {
    if (size > l.maxBytes) throw new DomainError(msg('Ukuran file melebihi batas {mb} MB.'), { mb: l.maxBytes / MB });
    if (l.usedBytes + size > l.quotaBytes) throw new DomainError(msg('Kuota penyimpanan organisasi tidak cukup untuk file ini.'));
  }

  /** Loads one document with the caller's level; NotFound when invisible or in the trash. */
  async function load(ctx: TenantContext, id: string, scope?: AccessScope) {
    const s = scope ?? await access.scope(ctx);
    const [doc] = await db.select().from(documents).where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.id, id), isNull(documents.deletedAt))).limit(1);
    if (!doc) throw new NotFoundError(msg('dokumen'));
    const [grant] = await db.select({ u: documentGrants.userId }).from(documentGrants)
      .where(and(eq(documentGrants.tenantId, ctx.tenantId), eq(documentGrants.documentId, id), eq(documentGrants.userId, ctx.userId))).limit(1);
    const level = documentLevel(s.principal, s.level(doc.folderId), doc, Boolean(grant));
    if (!level) throw new NotFoundError(msg('dokumen'));
    return { doc, level, scope: s };
  }

  return {
    limits,

    /** Step 1 of an upload: checks access, type and size, and returns the private key the browser uploads to. */
    async prepareUpload(ctx: TenantContext, input: { folderId: string; fileName: string; size: number }) {
      const scope = await access.scope(ctx);
      scope.require(input.folderId, 'contribute');
      if (!extensionAllowed(input.fileName)) throw new DomainError(msg('Tipe file tidak didukung. Gunakan PDF, DOCX, XLSX, PPTX, TXT, CSV, PNG, atau JPG.'));
      const l = await limits(ctx);
      checkSize(l, input.size);
      return { key: `${ctx.tenantId}/${ctx.userId}/${randomUUID()}/${safeFileName(input.fileName)}`, maxBytes: l.maxBytes };
    },

    /**
     * Step 2: reads the uploaded object, verifies type (from the content), size and quota, extracts the text and
     * creates the document (number per category and year) with version 1 as a draft. A rejected file is deleted.
     */
    async createFromUpload(ctx: TenantContext, input: NewDocumentInput) {
      const scope = await access.scope(ctx);
      scope.require(input.folderId, 'contribute');
      if (!keyBelongsTo(input.key, ctx.tenantId, ctx.userId)) throw new DomainError(msg('Unggahan tidak valid. Unggah ulang file.'));
      const l = await limits(ctx);
      const bytes = await readObject(input.key, l.maxBytes);
      if (!bytes) throw new DomainError(msg('File belum terunggah atau melebihi batas ukuran. Unggah ulang file.'));
      let ok = false;
      try {
        checkSize(l, bytes.length);
        const kind = sniff(bytes, input.fileName);
        if (!kind) throw new DomainError(msg('Isi file tidak sesuai dengan tipenya atau tipe file tidak didukung.'));
        const [cat] = await db.select({ id: categories.id, code: categories.code }).from(categories)
          .where(and(eq(categories.tenantId, ctx.tenantId), eq(categories.id, input.categoryId), eq(categories.isActive, true))).limit(1);
        if (!cat) throw new NotFoundError(msg('kategori'));
        const sha256 = createHash('sha256').update(bytes).digest('hex');
        const text = await extractText(kind, bytes);
        const year = jakartaYear();
        const created = await db.transaction(async (tx) => {
          const [counter] = await tx.insert(documentCounters).values({ tenantId: ctx.tenantId, categoryId: cat.id, year, value: 1 })
            .onConflictDoUpdate({ target: [documentCounters.tenantId, documentCounters.categoryId, documentCounters.year], set: { value: sql`${documentCounters.value} + 1` } })
            .returning({ value: documentCounters.value });
          const number = `${cat.code}-${year}-${String(counter!.value).padStart(4, '0')}`;
          const [doc] = await tx.insert(documents).values({
            tenantId: ctx.tenantId, number, title: input.title, description: input.description ?? null, categoryId: cat.id, folderId: input.folderId,
            ownerId: ctx.userId, departmentId: owningDepartment(scope, input.folderId), confidentiality: input.confidentiality,
            effectiveDate: input.effectiveDate ?? null, expiryDate: input.expiryDate ?? null, latestVersionNo: 1, createdBy: ctx.userId,
          }).returning({ id: documents.id, number: documents.number });
          const [version] = await tx.insert(documentVersions).values({
            tenantId: ctx.tenantId, documentId: doc!.id, versionNo: 1, storageKey: input.key, fileName: input.fileName, mimeType: MIME[kind],
            sizeBytes: bytes.length, sha256, changeNote: input.changeNote ?? null, uploadedBy: ctx.userId,
          }).returning({ id: documentVersions.id });
          if (text) await tx.insert(documentTexts).values({ tenantId: ctx.tenantId, versionId: version!.id, content: text.content, truncated: text.truncated });
          if (input.tags.length) await tx.insert(documentTags).values(input.tags.map((tag) => ({ tenantId: ctx.tenantId, documentId: doc!.id, tag })));
          await audit(tx, ctx, 'document.upload', 'document', doc!.id, { number, title: input.title, version: 1, fileName: input.fileName });
          return doc!;
        });
        ok = true;
        return created;
      } finally {
        if (!ok) await deleteObject(input.key);
      }
    },

    /** Documents of one folder the caller may see, newest first (DMS-FR-021; full list and filters in D6). */
    async listInFolder(ctx: TenantContext, folderId: string) {
      const scope = await access.scope(ctx);
      scope.require(folderId, 'view');
      const latest = db.$with('latest').as(db.selectDistinctOn([documentVersions.documentId], { documentId: documentVersions.documentId, status: documentVersions.status })
        .from(documentVersions).where(eq(documentVersions.tenantId, ctx.tenantId)).orderBy(documentVersions.documentId, desc(documentVersions.versionNo)));
      const rows = await db.with(latest).select({
        id: documents.id, number: documents.number, title: documents.title, confidentiality: documents.confidentiality, currentVersionId: documents.currentVersionId,
        expiryDate: documents.expiryDate, updatedAt: documents.updatedAt, categoryName: categories.name, ownerName: users.name, latestStatus: latest.status,
      }).from(documents)
        .innerJoin(categories, and(eq(categories.tenantId, documents.tenantId), eq(categories.id, documents.categoryId)))
        .innerJoin(users, and(eq(users.tenantId, documents.tenantId), eq(users.id, documents.ownerId)))
        .leftJoin(latest, eq(latest.documentId, documents.id))
        .where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.folderId, folderId), isNull(documents.deletedAt), visibleDocumentsSql(scope)))
        .orderBy(desc(documents.updatedAt)).limit(200);
      return rows.map((r) => ({ ...r, status: documentStatus(r.currentVersionId, r.latestStatus) }));
    },

    /** One document with the versions the caller may see (DMS-FR-009 history, DMS-FR-013 preview). */
    async get(ctx: TenantContext, id: string) {
      const { doc, level, scope } = await load(ctx, id);
      const [meta] = await db.select({ categoryName: categories.name, categoryCode: categories.code, ownerName: users.name, departmentName: departments.name })
        .from(documents)
        .innerJoin(categories, and(eq(categories.tenantId, documents.tenantId), eq(categories.id, documents.categoryId)))
        .innerJoin(users, and(eq(users.tenantId, documents.tenantId), eq(users.id, documents.ownerId)))
        .leftJoin(departments, and(eq(departments.tenantId, documents.tenantId), eq(departments.id, documents.departmentId)))
        .where(eq(documents.id, doc.id));
      const uploader = sql<string>`(select name from ${users} u where u.tenant_id = ${documentVersions.tenantId} and u.id = ${documentVersions.uploadedBy})`;
      const versions = (await db.select({
        id: documentVersions.id, versionNo: documentVersions.versionNo, fileName: documentVersions.fileName, mimeType: documentVersions.mimeType,
        sizeBytes: documentVersions.sizeBytes, status: documentVersions.status, changeNote: documentVersions.changeNote, uploadedBy: documentVersions.uploadedBy,
        uploaderName: uploader, createdAt: documentVersions.createdAt, hasText: sql<boolean>`exists (select 1 from ${documentTexts} t where t.tenant_id = ${documentVersions.tenantId} and t.version_id = ${documentVersions.id})`,
      }).from(documentVersions).where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.documentId, doc.id))).orderBy(desc(documentVersions.versionNo)))
        .filter((v) => versionVisible(level, v, ctx.userId));
      const tags = (await db.select({ tag: documentTags.tag }).from(documentTags).where(and(eq(documentTags.tenantId, ctx.tenantId), eq(documentTags.documentId, doc.id))).orderBy(asc(documentTags.tag))).map((t) => t.tag);
      const folder = scope.folders.get(doc.folderId)!;
      return {
        ...doc, ...meta!, level, versions, tags,
        folder: { id: folder.id, name: folder.name, visible: scope.levels.has(folder.id) },
        status: documentStatus(doc.currentVersionId, versions[0]?.status ?? null),
      };
    },

    /**
     * A version file for the download route: checks the access policy and records the preview or download in the
     * audit log (DMS-FR-013/024). Returns what the route needs to stream or redirect.
     */
    async openVersion(ctx: TenantContext, versionId: string, mode: 'view' | 'download') {
      const [v] = await db.select().from(documentVersions).where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.id, versionId))).limit(1);
      if (!v) throw new NotFoundError(msg('dokumen'));
      const { doc, level } = await load(ctx, v.documentId);
      if (!versionVisible(level, v, ctx.userId)) throw new NotFoundError(msg('dokumen'));
      await audit(db, ctx, mode === 'view' ? 'document.view' : 'document.download', 'document', doc.id, { number: doc.number, title: doc.title, version: v.versionNo, fileName: v.fileName });
      return { storageKey: v.storageKey, fileName: v.fileName, mimeType: v.mimeType, sizeBytes: v.sizeBytes };
    },

    /** Folders where the caller may upload (Kontribusi and up), labelled with their visible path. */
    async uploadFolders(ctx: TenantContext) {
      const scope = await access.scope(ctx);
      const label = (id: string) => {
        const names: string[] = [];
        for (let p: string | null = id; p && scope.levels.has(p); p = scope.folders.get(p)?.parentId ?? null) names.unshift(scope.folders.get(p)!.name);
        return names.join(' / ');
      };
      return [...scope.levels].filter(([, l]) => l === 'contribute' || l === 'manage').map(([id]) => ({ id, label: label(id) }))
        .sort((a, b) => a.label.localeCompare(b.label, 'id'));
    },
  };
}

export type DocumentDetail = Awaited<ReturnType<ReturnType<typeof documentsRepo>['get']>>;
export type { Level };
