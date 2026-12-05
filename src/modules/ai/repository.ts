import { and, asc, desc, eq } from 'drizzle-orm';
import { getDb, type Database } from '@/db/client';
import { categories, documentTags, documentTexts, documentVersions, documents, tenants } from '@/db/schema';
import { msg } from '@/i18n/translate';
import { versionVisible } from '@/modules/access/policy';
import { accessRepo } from '@/modules/access/repository';
import { documentLoader } from '@/modules/documents/repository';
import { documentStatus } from '@/modules/documents/schema';
import { extractText } from '@/modules/files/extract';
import { sniff } from '@/modules/files/sniff';
import { keyBelongsTo, readObject } from '@/modules/files/storage';
import { DomainError, NotFoundError, type TenantContext } from '@/modules/shared/policy';
import { audit } from '@/modules/shared/repository';

/** Gateway registration state of a tenant (ADR-0001). */
export function aiRepo(db: Database = getDb()) {
  return {
    async tenant(tenantId: string) {
      const [row] = await db.select({ id: tenants.id, name: tenants.name, aiRegisteredAt: tenants.aiRegisteredAt }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
      return row ?? null;
    },
    async markRegistered(tenantId: string) {
      await db.update(tenants).set({ aiRegisteredAt: new Date() }).where(eq(tenants.id, tenantId));
    },
  };
}

export const confidentialRefused = () => new DomainError(msg('Dokumen Rahasia tidak pernah dikirim ke AI.'));
export type AiAuditAction = 'document.ai_summary' | 'document.ai_question' | 'document.ai_changes';

/**
 * What the AI may read (DMS-AI-001..005, PRD §7.1). Every source goes through the access policy, and Rahasia
 * documents are refused before any text is read (DMS-Q-001).
 */
export function aiSourcesRepo(db: Database = getDb()) {
  const { load } = documentLoader(db);
  return {
    /**
     * One document version for a summary or question: the requested version if the caller may see it, otherwise the
     * version in force, otherwise the newest visible one. Null text when nothing could be extracted (e.g. a scan).
     */
    async document(ctx: TenantContext, documentId: string, versionId: string | null) {
      const { doc, level } = await load(ctx, documentId);
      if (doc.confidentiality === 'confidential') throw confidentialRefused();
      const versions = (await db.select().from(documentVersions)
        .where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.documentId, doc.id))).orderBy(desc(documentVersions.versionNo)))
        .filter((v) => versionVisible(level, v, ctx.userId));
      const version = (versionId ? versions.find((v) => v.id === versionId) : versions.find((v) => v.id === doc.currentVersionId) ?? versions[0]);
      if (!version) throw new NotFoundError(msg('versi'));
      const [[text], tags, [cat]] = await Promise.all([
        db.select({ content: documentTexts.content }).from(documentTexts).where(and(eq(documentTexts.tenantId, ctx.tenantId), eq(documentTexts.versionId, version.id))).limit(1),
        db.select({ tag: documentTags.tag }).from(documentTags).where(and(eq(documentTags.tenantId, ctx.tenantId), eq(documentTags.documentId, doc.id))).orderBy(asc(documentTags.tag)),
        db.select({ name: categories.name }).from(categories).where(and(eq(categories.tenantId, ctx.tenantId), eq(categories.id, doc.categoryId))).limit(1),
      ]);
      return {
        doc, version, text: text?.content.trim() ? text.content : null, tags: tags.map((t) => t.tag), categoryName: cat?.name ?? '',
        status: documentStatus(doc.currentVersionId, versions[0]?.status ?? null, doc),
      };
    },

    /** Confidentiality check for the change summary (the comparison itself checks access and is audited). */
    async assertNotConfidential(ctx: TenantContext, documentId: string) {
      const { doc } = await load(ctx, documentId);
      if (doc.confidentiality === 'confidential') throw confidentialRefused();
      return doc;
    },

    /** Records that a document's content was sent to the AI (who, which version, what kind). Never the question or answer. */
    async record(ctx: TenantContext, action: AiAuditAction, doc: Pick<typeof documents.$inferSelect, 'id' | 'number' | 'title'>, details: Record<string, unknown>) {
      await audit(db, ctx, action, 'document', doc.id, { number: doc.number, title: doc.title, ...details });
    },

    /**
     * DMS-AI-003: the text of a file the caller has just uploaded and not saved yet (their own key, a folder where they
     * may contribute), read from storage. Null when the file has no readable text.
     */
    async uploadText(ctx: TenantContext, input: { key: string; fileName: string; folderId: string }, maxBytes: number) {
      if (!keyBelongsTo(input.key, ctx.tenantId, ctx.userId)) throw new DomainError(msg('Unggahan tidak valid. Unggah ulang file.'));
      (await accessRepo(db).scope(ctx)).require(input.folderId, 'contribute');
      const bytes = await readObject(input.key, maxBytes);
      if (!bytes) throw new DomainError(msg('File belum terunggah atau melebihi batas ukuran. Unggah ulang file.'));
      const kind = sniff(bytes, input.fileName);
      if (!kind) throw new DomainError(msg('Isi file tidak sesuai dengan tipenya atau tipe file tidak didukung.'));
      const text = await extractText(kind, bytes);
      return text?.content.trim() ? text.content : null;
    },
  };
}
