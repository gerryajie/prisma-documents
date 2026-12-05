import { createHash, randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gte, ilike, inArray, isNull, lte, ne, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { getDb, type Database } from '@/db/client';
import {
  categories, departments, documentCounters, documentFollowers, documentGrants, documentTags, documentTexts, documentVersions, documents, tenants, users, type VersionMetadata,
} from '@/db/schema';
import { msg } from '@/i18n/translate';
import { atLeast, documentLevel, seesEverything, versionVisible, type Level } from '@/modules/access/policy';
import { accessRepo, visibleDocumentsSql, type AccessScope } from '@/modules/access/repository';
import { extractText } from '@/modules/files/extract';
import { MIME, extensionAllowed, safeFileName, sniff } from '@/modules/files/sniff';
import { deleteObject, keyBelongsTo, readObject } from '@/modules/files/storage';
import { DomainError, ForbiddenError, NotFoundError, PAGE_SIZE, isUniqueViolation, likePattern, type TenantContext } from '@/modules/shared/policy';
import { audit } from '@/modules/shared/repository';
import { metadataChanges, textDiff } from './compare';
import { documentStatus, type DocumentSearchParams, type DocumentStatus, type MetadataInput, type NewDocumentInput, type NewVersionInput } from './schema';

const MB = 1024 * 1024;
const OPEN = ['draft', 'in_review'] as const;
type DocRow = typeof documents.$inferSelect;

const snapshot = (d: Pick<DocRow, 'title' | 'description' | 'confidentiality' | 'effectiveDate' | 'expiryDate'>, tags: string[]): VersionMetadata => ({
  title: d.title, description: d.description, confidentiality: d.confidentiality, effectiveDate: d.effectiveDate, expiryDate: d.expiryDate, tags: [...tags].sort(),
});
const openVersionTaken = () => new DomainError(msg('Dokumen ini sudah punya draf atau versi yang sedang ditinjau. Selesaikan atau buang dulu sebelum menambah versi baru.'));
const jakartaYear = () => Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Asia/Jakarta' }).format(new Date()));

/** Latest version (number and status) per document of a tenant, for list statuses. */
export function latestVersions(db: Database, tenantId: string) {
  return db.$with('latest').as(db.selectDistinctOn([documentVersions.documentId], { documentId: documentVersions.documentId, id: documentVersions.id, status: documentVersions.status })
    .from(documentVersions).where(eq(documentVersions.tenantId, tenantId)).orderBy(documentVersions.documentId, desc(documentVersions.versionNo)));
}

/** `documentStatus` in SQL (lists, filters, dashboard counts); `latest` is `latestVersions(...)`, left-joined. */
export function statusSql(latest: ReturnType<typeof latestVersions>) {
  return sql<DocumentStatus>`case when ${documents.archivedAt} is not null then 'archived'
    when ${documents.currentVersionId} is not null then case when ${documents.expiryDate} < (now() at time zone 'Asia/Jakarta')::date then 'expired' else 'effective' end
    when ${latest.status} = 'in_review' then 'in_review' when ${latest.status} = 'rejected' then 'rejected' else 'draft' end`;
}

/** Archived documents are frozen (DMS-FR-016): no new version, restore, metadata edit or review until unarchived. */
export function assertNotArchived(doc: Pick<DocRow, 'archivedAt'>) {
  if (doc.archivedAt) throw new DomainError(msg('Dokumen ini diarsipkan. Buka arsipnya dulu untuk mengubahnya.'));
}

/** The folder's owning department: the nearest folder on the path with one (DMS-D-010). */
function owningDepartment(scope: AccessScope, folderId: string): string | null {
  for (let p: string | null = folderId; p; p = scope.folders.get(p)?.parentId ?? null) {
    const d = scope.folders.get(p)?.departmentId;
    if (d) return d;
  }
  return null;
}

/**
 * Loads documents under the access policy (shared by the documents and review repositories). `load` throws NotFound
 * when the document is invisible or in the trash; `levelOf` answers the same question for another user (reviewer
 * choice, notification recipients: DMS-NFR-003).
 */
export function documentLoader(db: Database = getDb()) {
  const access = accessRepo(db);
  async function levelWith(scope: AccessScope, tenantId: string, doc: DocRow): Promise<Level | null> {
    const [grant] = await db.select({ u: documentGrants.userId }).from(documentGrants)
      .where(and(eq(documentGrants.tenantId, tenantId), eq(documentGrants.documentId, doc.id), eq(documentGrants.userId, scope.principal.userId))).limit(1);
    return documentLevel(scope.principal, scope.level(doc.folderId), doc, Boolean(grant));
  }
  async function load(ctx: TenantContext, id: string, scope?: AccessScope) {
    const s = scope ?? await access.scope(ctx);
    const [doc] = await db.select().from(documents).where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.id, id), isNull(documents.deletedAt))).limit(1);
    if (!doc) throw new NotFoundError(msg('dokumen'));
    const level = await levelWith(s, ctx.tenantId, doc);
    if (!level) throw new NotFoundError(msg('dokumen'));
    return { doc, level, scope: s };
  }
  return {
    load,
    async loadAtLeast(ctx: TenantContext, id: string, min: Level) {
      const r = await load(ctx, id);
      if (!atLeast(r.level, min)) throw new ForbiddenError(msg('Akses Anda ke dokumen ini tidak cukup untuk tindakan ini.'));
      return r;
    },
    /** Level of another (active) user of the same tenant on a loaded document; null when they may not see it. */
    async levelOf(tenantId: string, userId: string, doc: DocRow): Promise<Level | null> {
      const [u] = await db.select({ role: users.role, isActive: users.isActive }).from(users).where(and(eq(users.tenantId, tenantId), eq(users.id, userId))).limit(1);
      if (!u?.isActive) return null;
      return levelWith(await access.scope({ tenantId, userId, role: u.role }), tenantId, doc);
    },
  };
}

/**
 * Documents and their files (DMS-FR-007/008/013). Every read and write is decided by the access policy
 * (`documentLevel`, `visibleDocumentsSql`); documents the caller may not see behave as non-existent.
 */
export function documentsRepo(db: Database = getDb()) {
  const access = accessRepo(db);

  async function limits(ctx: TenantContext) {
    const [t] = await db.select({ maxFileMb: tenants.maxFileMb, storageQuotaMb: tenants.storageQuotaMb }).from(tenants).where(eq(tenants.id, ctx.tenantId));
    // A restored version shares its file with an older one: count every stored object once.
    const files = db.selectDistinctOn([documentVersions.storageKey], { size: documentVersions.sizeBytes }).from(documentVersions)
      .where(eq(documentVersions.tenantId, ctx.tenantId)).orderBy(documentVersions.storageKey).as('files');
    const [used] = await db.select({ bytes: sql<number>`coalesce(sum(${files.size}), 0)`.mapWith(Number) }).from(files);
    return { maxBytes: t!.maxFileMb * MB, quotaBytes: t!.storageQuotaMb * MB, usedBytes: used?.bytes ?? 0 };
  }
  function checkSize(l: Awaited<ReturnType<typeof limits>>, size: number) {
    if (size > l.maxBytes) throw new DomainError(msg('Ukuran file melebihi batas {mb} MB.'), { mb: l.maxBytes / MB });
    if (l.usedBytes + size > l.quotaBytes) throw new DomainError(msg('Kuota penyimpanan organisasi tidak cukup untuk file ini.'));
  }

  const { load, loadAtLeast } = documentLoader(db);

  /** Reads an uploaded object and checks owner, size, quota and type (from the content). Caller deletes it on failure. */
  async function ingest(ctx: TenantContext, key: string, fileName: string) {
    if (!keyBelongsTo(key, ctx.tenantId, ctx.userId)) throw new DomainError(msg('Unggahan tidak valid. Unggah ulang file.'));
    const l = await limits(ctx);
    const bytes = await readObject(key, l.maxBytes);
    if (!bytes) throw new DomainError(msg('File belum terunggah atau melebihi batas ukuran. Unggah ulang file.'));
    checkSize(l, bytes.length);
    const kind = sniff(bytes, fileName);
    if (!kind) throw new DomainError(msg('Isi file tidak sesuai dengan tipenya atau tipe file tidak didukung.'));
    return { bytes, kind, sha256: createHash('sha256').update(bytes).digest('hex'), text: await extractText(kind, bytes) };
  }
  const tagsOf = async (documentId: string, tenantId: string) =>
    (await db.select({ tag: documentTags.tag }).from(documentTags).where(and(eq(documentTags.tenantId, tenantId), eq(documentTags.documentId, documentId))).orderBy(asc(documentTags.tag))).map((t) => t.tag);
  /** Locks the document row (version numbers and the one-open-version rule are decided under it). */
  async function lockDocument(tx: Parameters<Parameters<Database['transaction']>[0]>[0], ctx: TenantContext, id: string) {
    const [doc] = await tx.select().from(documents).where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.id, id))).for('update');
    const [open] = await tx.select({ id: documentVersions.id }).from(documentVersions)
      .where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.documentId, id), inArray(documentVersions.status, [...OPEN]))).limit(1);
    return { doc: doc!, hasOpen: Boolean(open) };
  }

  /** Active staff and managers other than the document owner (owner/admin already see every document). */
  const appointable = (ctx: TenantContext, doc: DocRow) => db.select({ id: users.id, name: users.name }).from(users)
    .where(and(eq(users.tenantId, ctx.tenantId), eq(users.isActive, true), inArray(users.role, ['manager', 'staff']), ne(users.id, doc.ownerId))).orderBy(asc(users.name));
  async function requireAppointer(ctx: TenantContext, id: string) {
    const { doc, level } = await load(ctx, id);
    if (!atLeast(level, 'manage') && doc.ownerId !== ctx.userId) throw new ForbiddenError(msg('Hanya pemilik dokumen atau yang punya hak Kelola yang dapat menunjuk pembaca.'));
    return doc;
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
      let ok = false;
      try {
        const { bytes, kind, sha256, text } = await ingest(ctx, input.key, input.fileName);
        const [cat] = await db.select({ id: categories.id, code: categories.code }).from(categories)
          .where(and(eq(categories.tenantId, ctx.tenantId), eq(categories.id, input.categoryId), eq(categories.isActive, true))).limit(1);
        if (!cat) throw new NotFoundError(msg('kategori'));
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
            metadata: snapshot({ ...input, description: input.description ?? null, effectiveDate: input.effectiveDate ?? null, expiryDate: input.expiryDate ?? null }, input.tags),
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
      const latest = latestVersions(db, ctx.tenantId);
      return db.with(latest).select({
        id: documents.id, number: documents.number, title: documents.title, confidentiality: documents.confidentiality,
        expiryDate: documents.expiryDate, updatedAt: documents.updatedAt, categoryName: categories.name, ownerName: users.name, status: statusSql(latest),
      }).from(documents)
        .innerJoin(categories, and(eq(categories.tenantId, documents.tenantId), eq(categories.id, documents.categoryId)))
        .innerJoin(users, and(eq(users.tenantId, documents.tenantId), eq(users.id, documents.ownerId)))
        .leftJoin(latest, eq(latest.documentId, documents.id))
        .where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.folderId, folderId), isNull(documents.deletedAt), visibleDocumentsSql(scope)))
        .orderBy(desc(documents.updatedAt)).limit(200);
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
      const nameOf = (col: SQLWrapper) => sql<string | null>`(select name from ${users} u where u.tenant_id = ${documentVersions.tenantId} and u.id = ${col})`;
      const uploader = nameOf(documentVersions.uploadedBy);
      const all = (await db.select({
        id: documentVersions.id, versionNo: documentVersions.versionNo, fileName: documentVersions.fileName, mimeType: documentVersions.mimeType,
        sizeBytes: documentVersions.sizeBytes, status: documentVersions.status, changeNote: documentVersions.changeNote, uploadedBy: documentVersions.uploadedBy,
        uploaderName: uploader, createdAt: documentVersions.createdAt, restoredFrom: documentVersions.restoredFrom,
        submittedBy: documentVersions.submittedBy, submittedAt: documentVersions.submittedAt, reviewerId: documentVersions.reviewerId, reviewerName: nameOf(documentVersions.reviewerId),
        decidedByName: nameOf(documentVersions.decidedBy), decidedAt: documentVersions.decidedAt, decisionNote: documentVersions.decisionNote, hasText: sql<boolean>`exists (select 1 from ${documentTexts} t where t.tenant_id = ${documentVersions.tenantId} and t.version_id = ${documentVersions.id})`,
      }).from(documentVersions).where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.documentId, doc.id))).orderBy(desc(documentVersions.versionNo)));
      const open = all.find((v) => (OPEN as readonly string[]).includes(v.status));
      const versions = all.filter((v) => versionVisible(level, v, ctx.userId));
      const tags = await tagsOf(doc.id, ctx.tenantId);
      const contribute = atLeast(level, 'contribute') && !doc.archivedAt;
      const [follow] = await db.select({ u: documentFollowers.userId }).from(documentFollowers)
        .where(and(eq(documentFollowers.tenantId, ctx.tenantId), eq(documentFollowers.documentId, doc.id), eq(documentFollowers.userId, ctx.userId))).limit(1);
      const can = {
        edit: contribute,
        changeConfidentiality: atLeast(level, 'manage') || doc.ownerId === ctx.userId && contribute,
        newVersion: contribute && !open,
        restore: (v: { id: string; status: string }) => contribute && !open && !(OPEN as readonly string[]).includes(v.status) && v.id !== doc.currentVersionId,
        discard: (v: { status: string; versionNo: number; uploadedBy: string }) => v.status === 'draft' && v.versionNo > 1 && contribute && (v.uploadedBy === ctx.userId || atLeast(level, 'manage')),
      };
      // DMS-FR-011: what the caller may do with the open version (the review repository re-checks every rule).
      const openShown = open && versions.some((v) => v.id === open.id) ? open : null;
      const manage = atLeast(level, 'manage');
      const lifecycle = {
        appoint: manage || doc.ownerId === ctx.userId,
        archive: manage && !doc.archivedAt && !!doc.currentVersionId && !open,
        unarchive: manage && !!doc.archivedAt,
        trash: (manage || doc.ownerId === ctx.userId) && (!doc.currentVersionId || !!doc.archivedAt) && open?.status !== 'in_review',
      };
      const review = {
        submit: !!openShown && openShown.status === 'draft' && contribute && (openShown.uploadedBy === ctx.userId || atLeast(level, 'manage')),
        withdraw: !!openShown && openShown.status === 'in_review' && (openShown.submittedBy === ctx.userId || openShown.uploadedBy === ctx.userId),
        decide: !!openShown && openShown.status === 'in_review' && openShown.reviewerId === ctx.userId && atLeast(level, 'manage'),
        reassign: !!openShown && openShown.status === 'in_review' && seesEverything(ctx),
      };
      const folder = scope.folders.get(doc.folderId)!;
      return {
        ...doc, ...meta!, level, versions, tags,
        openVersionNo: openShown?.versionNo ?? null,
        openVersion: openShown, following: Boolean(follow), review,
        can: {
          edit: can.edit, changeConfidentiality: can.changeConfidentiality, newVersion: can.newVersion,
          restore: versions.filter(can.restore).map((v) => v.id), discard: versions.filter(can.discard).map((v) => v.id), ...lifecycle,
        },
        folder: { id: folder.id, name: folder.name, visible: scope.levels.has(folder.id) },
        status: documentStatus(doc.currentVersionId, versions[0]?.status ?? null, doc),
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

    /** DMS-FR-009 step 1 of a new version: Kontribusi on the document, no open version, type and size. */
    async prepareVersionUpload(ctx: TenantContext, documentId: string, input: { fileName: string; size: number }) {
      const { doc } = await loadAtLeast(ctx, documentId, 'contribute');
      assertNotArchived(doc);
      const [open] = await db.select({ id: documentVersions.id }).from(documentVersions)
        .where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.documentId, doc.id), inArray(documentVersions.status, [...OPEN]))).limit(1);
      if (open) throw openVersionTaken();
      if (!extensionAllowed(input.fileName)) throw new DomainError(msg('Tipe file tidak didukung. Gunakan PDF, DOCX, XLSX, PPTX, TXT, CSV, PNG, atau JPG.'));
      const l = await limits(ctx);
      checkSize(l, input.size);
      return { key: `${ctx.tenantId}/${ctx.userId}/${randomUUID()}/${safeFileName(input.fileName)}`, maxBytes: l.maxBytes };
    },

    /**
     * DMS-FR-009 step 2: the uploaded file becomes the next version, as a draft with the required change note and the
     * document's current metadata. A file identical to an existing version is refused (restore that version instead).
     */
    async createVersion(ctx: TenantContext, documentId: string, input: NewVersionInput) {
      if (!keyBelongsTo(input.key, ctx.tenantId, ctx.userId)) throw new DomainError(msg('Unggahan tidak valid. Unggah ulang file.'));
      let ok = false;
      try {
        await loadAtLeast(ctx, documentId, 'contribute');
        const { bytes, kind, sha256, text } = await ingest(ctx, input.key, input.fileName);
        const [same] = await db.select({ versionNo: documentVersions.versionNo }).from(documentVersions)
          .where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.documentId, documentId), eq(documentVersions.sha256, sha256))).limit(1);
        if (same) throw new DomainError(msg('File ini sama persis dengan versi {v}. Untuk memakai versi lama, pulihkan versi itu.'), { v: same.versionNo });
        const tags = await tagsOf(documentId, ctx.tenantId);
        const created = await db.transaction(async (tx) => {
          const { doc, hasOpen } = await lockDocument(tx, ctx, documentId);
          assertNotArchived(doc);
          if (hasOpen) throw openVersionTaken();
          const versionNo = doc.latestVersionNo + 1;
          const [version] = await tx.insert(documentVersions).values({
            tenantId: ctx.tenantId, documentId, versionNo, storageKey: input.key, fileName: input.fileName, mimeType: MIME[kind],
            sizeBytes: bytes.length, sha256, changeNote: input.changeNote, uploadedBy: ctx.userId, metadata: snapshot(doc, tags),
          }).returning({ id: documentVersions.id });
          if (text) await tx.insert(documentTexts).values({ tenantId: ctx.tenantId, versionId: version!.id, content: text.content, truncated: text.truncated });
          await tx.update(documents).set({ latestVersionNo: versionNo, updatedAt: new Date() }).where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.id, documentId)));
          await audit(tx, ctx, 'document.version_upload', 'document', documentId, { number: doc.number, title: doc.title, version: versionNo, fileName: input.fileName, reason: input.changeNote });
          return { id: version!.id, versionNo };
        }).catch((err) => { if (isUniqueViolation(err)) throw openVersionTaken(); throw err; });
        ok = true;
        return created;
      } finally {
        if (!ok) await deleteObject(input.key);
      }
    },

    /** DMS-FR-009: an older version comes back as a new draft with the same file; history is never overwritten. */
    async restoreVersion(ctx: TenantContext, versionId: string, changeNote: string) {
      const [v] = await db.select().from(documentVersions).where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.id, versionId))).limit(1);
      if (!v) throw new NotFoundError(msg('versi'));
      const { level } = await loadAtLeast(ctx, v.documentId, 'contribute');
      if (!versionVisible(level, v, ctx.userId)) throw new NotFoundError(msg('versi'));
      if ((OPEN as readonly string[]).includes(v.status)) throw new DomainError(msg('Versi ini masih terbuka dan tidak perlu dipulihkan.'));
      const [text] = await db.select({ content: documentTexts.content, truncated: documentTexts.truncated }).from(documentTexts)
        .where(and(eq(documentTexts.tenantId, ctx.tenantId), eq(documentTexts.versionId, v.id))).limit(1);
      const tags = await tagsOf(v.documentId, ctx.tenantId);
      return db.transaction(async (tx) => {
        const { doc, hasOpen } = await lockDocument(tx, ctx, v.documentId);
        assertNotArchived(doc);
        if (hasOpen) throw openVersionTaken();
        if (doc.currentVersionId === v.id) throw new DomainError(msg('Versi ini sedang berlaku.'));
        const versionNo = doc.latestVersionNo + 1;
        const [created] = await tx.insert(documentVersions).values({
          tenantId: ctx.tenantId, documentId: doc.id, versionNo, storageKey: v.storageKey, fileName: v.fileName, mimeType: v.mimeType,
          sizeBytes: v.sizeBytes, sha256: v.sha256, changeNote, uploadedBy: ctx.userId, metadata: snapshot(doc, tags), restoredFrom: v.versionNo,
        }).returning({ id: documentVersions.id });
        if (text) await tx.insert(documentTexts).values({ tenantId: ctx.tenantId, versionId: created!.id, content: text.content, truncated: text.truncated });
        await tx.update(documents).set({ latestVersionNo: versionNo, updatedAt: new Date() }).where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.id, doc.id)));
        await audit(tx, ctx, 'document.version_restore', 'document', doc.id, { number: doc.number, title: doc.title, version: versionNo, from: v.versionNo, fileName: v.fileName, reason: changeNote });
        return { id: created!.id, versionNo };
      }).catch((err) => { if (isUniqueViolation(err)) throw openVersionTaken(); throw err; });
    },

    /**
     * Throws away a draft of version 2 or later (its uploader, or Kelola). Version 1 is the document itself: it goes to
     * the trash with the document (D7). The file is deleted unless an older version still uses it (a restore).
     */
    async discardDraft(ctx: TenantContext, versionId: string) {
      const [v] = await db.select().from(documentVersions).where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.id, versionId))).limit(1);
      if (!v) throw new NotFoundError(msg('versi'));
      const { level } = await loadAtLeast(ctx, v.documentId, 'contribute');
      if (!versionVisible(level, v, ctx.userId)) throw new NotFoundError(msg('versi'));
      if (v.uploadedBy !== ctx.userId && !atLeast(level, 'manage')) throw new ForbiddenError(msg('Hanya pengunggah draf atau yang punya hak Kelola yang dapat membuangnya.'));
      if (v.status !== 'draft') throw new DomainError(msg('Hanya draf yang dapat dibuang.'));
      if (v.versionNo === 1) throw new DomainError(msg('Draf versi 1 adalah dokumen itu sendiri dan tidak dapat dibuang terpisah.'));
      await db.transaction(async (tx) => {
        const { doc } = await lockDocument(tx, ctx, v.documentId);
        await tx.delete(documentVersions).where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.id, v.id), eq(documentVersions.status, 'draft')));
        // Version numbers stay continuous: the next version reuses this number.
        await tx.update(documents).set({ latestVersionNo: v.versionNo - 1, updatedAt: new Date() })
          .where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.id, doc.id), eq(documents.latestVersionNo, v.versionNo)));
        await audit(tx, ctx, 'document.draft_delete', 'document', doc.id, { number: doc.number, title: doc.title, version: v.versionNo, fileName: v.fileName });
      });
      const [shared] = await db.select({ id: documentVersions.id }).from(documentVersions)
        .where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.storageKey, v.storageKey), ne(documentVersions.id, v.id))).limit(1);
      if (!shared) await deleteObject(v.storageKey);
      return { documentId: v.documentId };
    },

    /**
     * DMS-FR-007 metadata edit (Kontribusi). Changing the confidentiality changes who may see the document, so only
     * its owner or Kelola may do it. An open draft's recorded metadata follows; decided versions keep theirs.
     */
    async updateMetadata(ctx: TenantContext, id: string, input: MetadataInput) {
      const { doc, level } = await loadAtLeast(ctx, id, 'contribute');
      assertNotArchived(doc);
      const tags = await tagsOf(id, ctx.tenantId);
      const before = snapshot(doc, tags);
      const after = snapshot({ ...input, description: input.description ?? null, effectiveDate: input.effectiveDate ?? null, expiryDate: input.expiryDate ?? null }, input.tags);
      const changes = metadataChanges(before, after);
      if (!changes.length) return { changed: false };
      if (before.confidentiality !== after.confidentiality && doc.ownerId !== ctx.userId && !atLeast(level, 'manage'))
        throw new ForbiddenError(msg('Hanya pemilik dokumen atau yang punya hak Kelola yang dapat mengubah kerahasiaan.'));
      await db.transaction(async (tx) => {
        await tx.update(documents).set({
          title: after.title, description: after.description, confidentiality: after.confidentiality, effectiveDate: after.effectiveDate, expiryDate: after.expiryDate, updatedAt: new Date(),
        }).where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.id, id)));
        await tx.delete(documentTags).where(and(eq(documentTags.tenantId, ctx.tenantId), eq(documentTags.documentId, id)));
        if (after.tags.length) await tx.insert(documentTags).values(after.tags.map((tag) => ({ tenantId: ctx.tenantId, documentId: id, tag })));
        await tx.update(documentVersions).set({ metadata: after })
          .where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.documentId, id), inArray(documentVersions.status, [...OPEN])));
        await audit(tx, ctx, 'document.update', 'document', id, { number: doc.number, title: after.title, fields: changes.map((c) => c.field) });
      });
      return { changed: true };
    },

    /**
     * DMS-FR-010: metadata recorded with two versions and a line diff of their text (older first). Both versions
     * must be visible to the caller; the comparison shows content, so it is audited like a preview.
     */
    async compare(ctx: TenantContext, documentId: string, aId: string, bId: string) {
      const { doc, level } = await load(ctx, documentId);
      const rows = await db.select().from(documentVersions)
        .where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.documentId, doc.id), inArray(documentVersions.id, [aId, bId])));
      const visible = rows.filter((v) => versionVisible(level, v, ctx.userId));
      if (aId === bId || visible.length !== 2) throw new NotFoundError(msg('versi'));
      const [a, b] = visible.sort((x, y) => x.versionNo - y.versionNo) as [typeof rows[number], typeof rows[number]];
      const texts = new Map((await db.select({ versionId: documentTexts.versionId, content: documentTexts.content }).from(documentTexts)
        .where(and(eq(documentTexts.tenantId, ctx.tenantId), inArray(documentTexts.versionId, [a.id, b.id])))).map((t) => [t.versionId, t.content]));
      const ta = texts.get(a.id), tb = texts.get(b.id);
      await audit(db, ctx, 'document.compare', 'document', doc.id, { number: doc.number, title: doc.title, from: a.versionNo, version: b.versionNo });
      const side = (v: typeof a) => ({ id: v.id, versionNo: v.versionNo, fileName: v.fileName, mimeType: v.mimeType, sizeBytes: v.sizeBytes, status: v.status, createdAt: v.createdAt, changeNote: v.changeNote, restoredFrom: v.restoredFrom });
      return {
        a: side(a), b: side(b),
        sameFile: a.sha256 === b.sha256,
        metadata: metadataChanges(a.metadata, b.metadata),
        text: ta === undefined || tb === undefined ? { kind: 'missing' as const } : (() => { const d = textDiff(ta, tb); return d ? { kind: 'diff' as const, ...d } : { kind: 'too_large' as const }; })(),
      };
    },

    /**
     * DMS-FR-014/021: documents the caller may see, filtered, sorted and paged. `q` matches the number, title,
     * description and tags (substring) and, by full-text in Indonesian and English, the metadata and the text of the
     * version the caller is shown (the version in force, else the newest), never a draft a reader may not open.
     * Snippets mark matches with \u0002...\u0003 (control characters never present in extracted text).
     */
    async search(ctx: TenantContext, p: DocumentSearchParams, pageSize = PAGE_SIZE) {
      const scope = await access.scope(ctx);
      const latest = latestVersions(db, ctx.tenantId);
      const status = statusSql(latest);
      const where: SQL[] = [eq(documents.tenantId, ctx.tenantId), isNull(documents.deletedAt), visibleDocumentsSql(scope)];
      const q = p.q?.trim() ?? '';
      const tsq = sql`(websearch_to_tsquery('indonesian', ${q}) || websearch_to_tsquery('english', ${q}))`;
      const like = likePattern(q);
      const metaVector = sql`(to_tsvector('indonesian', ${documents.title} || ' ' || coalesce(${documents.description}, '')) || to_tsvector('english', ${documents.title} || ' ' || coalesce(${documents.description}, '')))`;
      if (q) {
        where.push(or(
          ilike(documents.number, like), ilike(documents.title, like), ilike(documents.description, like),
          sql`exists (select 1 from ${documentTags} tg where tg.tenant_id = ${documents.tenantId} and tg.document_id = ${documents.id} and tg.tag ilike ${like})`,
          sql`${metaVector} @@ ${tsq}`, sql`${documentTexts.searchVector} @@ ${tsq}`,
        )!);
      }
      if (p.category) where.push(eq(documents.categoryId, p.category));
      if (p.folder) {
        const ids = new Set([p.folder]);
        if (p.sub !== '0') for (let grew = true; grew;) { grew = false; for (const f of scope.folders.values()) if (f.parentId && ids.has(f.parentId) && !ids.has(f.id)) { ids.add(f.id); grew = true; } }
        where.push(inArray(documents.folderId, [...ids]));
      }
      if (p.status) where.push(sql`${status} = ${p.status}`);
      if (p.confidentiality) where.push(eq(documents.confidentiality, p.confidentiality));
      if (p.owner) where.push(eq(documents.ownerId, p.owner));
      const dateCol = p.dateField === 'effective' ? sql`${documents.effectiveDate}` : p.dateField === 'expiry' ? sql`${documents.expiryDate}` : sql`(${documents.updatedAt} at time zone 'Asia/Jakarta')::date`;
      if (p.from) where.push(gte(dateCol, p.from));
      if (p.to) where.push(lte(dateCol, p.to));

      const rank = q ? sql<number>`(case when ${documents.number} ilike ${like} then 3 else 0 end) + (case when ${documents.title} ilike ${like} then 2 else 0 end)
        + coalesce(ts_rank(${metaVector}, ${tsq}), 0) + coalesce(ts_rank(${documentTexts.searchVector}, ${tsq}), 0)` : sql<number>`0`;
      const sort = p.sort ?? (q ? 'relevance' : 'updated');
      const order = sort === 'relevance' && q ? [desc(rank), desc(documents.updatedAt)] : sort === 'number' ? [asc(documents.number)] : sort === 'title' ? [asc(sql`lower(${documents.title})`), asc(documents.number)]
        : sort === 'expiry' ? [sql`${documents.expiryDate} asc nulls last`, asc(documents.number)] : [desc(documents.updatedAt)];
      const opts = 'StartSel=\u0002, StopSel=\u0003, MaxFragments=2, MaxWords=24, MinWords=8, ShortWord=2, FragmentDelimiter=" … "';
      const snippet = q ? sql<string | null>`case when ${documentTexts.searchVector} @@ ${tsq} then ts_headline('indonesian', left(${documentTexts.content}, 100000), ${tsq}, ${opts}) end` : sql<null>`null`;

      const rows = await db.with(latest).select({
        id: documents.id, number: documents.number, title: documents.title, confidentiality: documents.confidentiality, folderId: documents.folderId,
        expiryDate: documents.expiryDate, effectiveDate: documents.effectiveDate, updatedAt: documents.updatedAt, categoryName: categories.name, ownerName: users.name,
        status, snippet, total: sql<number>`count(*) over()`.mapWith(Number),
      }).from(documents)
        .innerJoin(categories, and(eq(categories.tenantId, documents.tenantId), eq(categories.id, documents.categoryId)))
        .innerJoin(users, and(eq(users.tenantId, documents.tenantId), eq(users.id, documents.ownerId)))
        .leftJoin(latest, eq(latest.documentId, documents.id))
        .leftJoin(documentTexts, and(eq(documentTexts.tenantId, documents.tenantId), eq(documentTexts.versionId, sql`coalesce(${documents.currentVersionId}, ${latest.id})`)))
        .where(and(...where)).orderBy(...order).limit(pageSize).offset((p.page - 1) * pageSize);
      const folderName = (id: string) => (scope.levels.has(id) ? scope.folders.get(id)?.name ?? null : null);
      return {
        total: rows[0]?.total ?? 0,
        rows: rows.map(({ total: _t, ...r }) => ({ ...r, folderName: folderName(r.folderId) })),
      };
    },

    /** DMS-FR-022 header search: visible folders whose name contains `q`, with their visible path. */
    async searchFolders(ctx: TenantContext, q: string, limit = 8) {
      const scope = await access.scope(ctx);
      const needle = q.trim().toLocaleLowerCase('id');
      if (needle.length < 2) return { total: 0, rows: [] };
      const path = (id: string) => {
        const names: string[] = [];
        for (let p = scope.folders.get(id)?.parentId ?? null; p && scope.levels.has(p); p = scope.folders.get(p)?.parentId ?? null) names.unshift(scope.folders.get(p)!.name);
        return names.join(' / ');
      };
      const hits = [...scope.levels.keys()].map((id) => scope.folders.get(id)!).filter((f) => f.name.toLocaleLowerCase('id').includes(needle))
        .sort((a, b) => Number(!a.name.toLocaleLowerCase('id').startsWith(needle)) - Number(!b.name.toLocaleLowerCase('id').startsWith(needle)) || a.name.localeCompare(b.name, 'id'));
      return { total: hits.length, rows: hits.slice(0, limit).map((f) => ({ id: f.id, name: f.name, path: path(f.id) })) };
    },

    /** Filter choices for the document list: visible folders (with their path) and the tenant's users as owners. */
    async searchOptions(ctx: TenantContext) {
      const scope = await access.scope(ctx);
      const label = (id: string) => {
        const names: string[] = [];
        for (let p: string | null = id; p && scope.levels.has(p); p = scope.folders.get(p)?.parentId ?? null) names.unshift(scope.folders.get(p)!.name);
        return names.join(' / ');
      };
      const folders = [...scope.levels.keys()].map((id) => ({ id, label: label(id) })).sort((a, b) => a.label.localeCompare(b.label, 'id'));
      const owners = await db.select({ id: users.id, name: users.name }).from(users).where(eq(users.tenantId, ctx.tenantId)).orderBy(asc(users.name));
      return { folders, owners };
    },

    /**
     * DMS-FR-012 direct appointments: named users read the version in force whatever their folder access (also for
     * Rahasia). Managed by Kelola or the document owner; null for anyone else. Owner/admin see everything anyway and
     * are not offered; neither is the document owner.
     */
    async appointees(ctx: TenantContext, id: string) {
      const { doc, level } = await load(ctx, id);
      if (!atLeast(level, 'manage') && doc.ownerId !== ctx.userId) return null;
      const [rows, people] = await Promise.all([
        db.select({ userId: users.id, name: users.name, role: users.role, isActive: users.isActive }).from(documentGrants)
          .innerJoin(users, and(eq(users.tenantId, documentGrants.tenantId), eq(users.id, documentGrants.userId)))
          .where(and(eq(documentGrants.tenantId, ctx.tenantId), eq(documentGrants.documentId, doc.id))).orderBy(asc(users.name)),
        appointable(ctx, doc),
      ]);
      const taken = new Set(rows.map((r) => r.userId));
      return { rows, candidates: people.filter((u) => !taken.has(u.id)) };
    },

    async appoint(ctx: TenantContext, id: string, userId: string) {
      const doc = await requireAppointer(ctx, id);
      const person = (await appointable(ctx, doc)).find((u) => u.id === userId);
      if (!person) throw new DomainError(msg('Pilih pengguna aktif selain Pemilik, Admin, dan pemilik dokumen.'));
      await db.transaction(async (tx) => {
        const [row] = await tx.insert(documentGrants).values({ tenantId: ctx.tenantId, documentId: doc.id, userId }).onConflictDoNothing().returning({ u: documentGrants.userId });
        if (row) await audit(tx, ctx, 'document.access_change', 'document', doc.id, { number: doc.number, title: doc.title, principal: person.name, level: 'view', change: 'grant' });
      });
    },

    async unappoint(ctx: TenantContext, id: string, userId: string) {
      const doc = await requireAppointer(ctx, id);
      await db.transaction(async (tx) => {
        const [row] = await tx.delete(documentGrants)
          .where(and(eq(documentGrants.tenantId, ctx.tenantId), eq(documentGrants.documentId, doc.id), eq(documentGrants.userId, userId))).returning({ u: documentGrants.userId });
        if (!row) return;
        const [u] = await tx.select({ name: users.name }).from(users).where(and(eq(users.tenantId, ctx.tenantId), eq(users.id, userId)));
        await audit(tx, ctx, 'document.access_change', 'document', doc.id, { number: doc.number, title: doc.title, principal: u?.name ?? null, from: 'view', change: 'revoke' });
      });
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
