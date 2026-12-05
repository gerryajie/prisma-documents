import { z } from 'zod';
import { msg } from '@/i18n/translate';
import { todayWib } from '@/lib/dates';
import { listParams, optionalText } from '@/modules/shared/policy';
import type { Confidentiality } from '@/modules/access/policy';

export const CONFIDENTIALITY: readonly Confidentiality[] = ['internal', 'restricted', 'confidential'];
export const CONFIDENTIALITY_LABEL: Record<Confidentiality, string> = { internal: msg('Internal'), restricted: msg('Terbatas'), confidential: msg('Rahasia') };
export const CONFIDENTIALITY_HINT: Record<Confidentiality, string> = {
  internal: msg('Semua yang punya akses ke folder dapat membaca versi yang berlaku.'),
  restricted: msg('Hanya yang punya hak Kontribusi atau Kelola di folder ini.'),
  confidential: msg('Hanya Pemilik, Admin, pemilik dokumen, dan orang yang ditunjuk langsung. Tidak pernah dikirim ke AI.'),
};

const isoDate = z.union([z.literal(''), z.iso.date(msg('Tanggal tidak valid.'))]).transform((v) => (v === '' ? null : v)).nullable().optional();

/** Free tags: comma-separated, stored lower case, 1-40 characters each, at most 10 (DMS-FR-007). */
export const tagsInput = z.string().max(500).optional().transform((v) => [...new Set((v ?? '').split(',').map((s) => s.trim().toLowerCase().replace(/\s+/g, ' ')).filter(Boolean))])
  .refine((tags) => tags.length <= 10, msg('Maksimal 10 tag.'))
  .refine((tags) => tags.every((x) => x.length <= 40), msg('Setiap tag maksimal 40 karakter.'));

/** DMS-FR-007 metadata of a new document (the file itself is already uploaded under `key`). */
export const newDocumentInput = z.object({
  key: z.string().min(1).max(400),
  fileName: z.string().trim().min(1).max(255),
  folderId: z.uuid(msg('Pilih folder.')),
  title: z.string().trim().min(2, msg('Judul minimal 2 karakter.')).max(200, msg('Judul maksimal 200 karakter.')),
  description: optionalText(2000),
  categoryId: z.uuid(msg('Pilih kategori.')),
  confidentiality: z.enum(CONFIDENTIALITY as [Confidentiality, ...Confidentiality[]], msg('Pilih tingkat kerahasiaan.')),
  effectiveDate: isoDate,
  expiryDate: isoDate,
  tags: tagsInput,
  changeNote: optionalText(500),
}).refine((v) => !v.effectiveDate || !v.expiryDate || v.expiryDate >= v.effectiveDate, { path: ['expiryDate'], message: msg('Tanggal kedaluwarsa tidak boleh sebelum tanggal berlaku.') });
export type NewDocumentInput = z.infer<typeof newDocumentInput>;

const changeNote = z.string().trim().min(3, msg('Isi catatan perubahan, minimal 3 karakter.')).max(500, msg('Catatan perubahan maksimal 500 karakter.'));

/** DMS-FR-009: a new version of an existing document; the change note is required. */
export const newVersionInput = z.object({
  key: z.string().min(1).max(400),
  fileName: z.string().trim().min(1).max(255),
  changeNote,
});
export type NewVersionInput = z.infer<typeof newVersionInput>;

/** DMS-FR-009: an older version restored as a new draft. */
export const restoreVersionInput = z.object({ changeNote });

/** Editable metadata (DMS-FR-007). Number, category and folder are not edited here. */
export const metadataInput = z.object({
  title: z.string().trim().min(2, msg('Judul minimal 2 karakter.')).max(200, msg('Judul maksimal 200 karakter.')),
  description: optionalText(2000),
  confidentiality: z.enum(CONFIDENTIALITY as [Confidentiality, ...Confidentiality[]], msg('Pilih tingkat kerahasiaan.')),
  effectiveDate: isoDate,
  expiryDate: isoDate,
  tags: tagsInput,
}).refine((v) => !v.effectiveDate || !v.expiryDate || v.expiryDate >= v.effectiveDate, { path: ['expiryDate'], message: msg('Tanggal kedaluwarsa tidak boleh sebelum tanggal berlaku.') });
export type MetadataInput = z.infer<typeof metadataInput>;

/** DMS-FR-011 review inputs. */
export const reviewerInput = z.object({ reviewerId: z.uuid(msg('Pilih peninjau.')) });
/** DMS-FR-012 direct appointment on one document. */
export const appointInput = z.object({ userId: z.uuid(msg('Pilih pengguna.')) });
export const approveInput = z.object({ note: optionalText(500) });
export const rejectInput = z.object({
  reason: z.string().trim().min(3, msg('Isi alasan penolakan, minimal 3 karakter.')).max(500, msg('Alasan maksimal 500 karakter.')),
});

/** Labels of the metadata fields, for the comparison and the audit log. */
export const METADATA_LABEL: Record<string, string> = {
  title: msg('Judul'), description: msg('Deskripsi'), confidentiality: msg('Kerahasiaan'),
  effectiveDate: msg('Tanggal berlaku'), expiryDate: msg('Tanggal kedaluwarsa'), tags: msg('Tag'),
};

export const prepareUploadInput = z.object({
  folderId: z.uuid(),
  fileName: z.string().trim().min(1).max(255),
  size: z.number().int().positive(),
});

export type DocumentStatus = 'draft' | 'in_review' | 'effective' | 'expired' | 'rejected' | 'archived';
export const DOCUMENT_STATUSES: readonly DocumentStatus[] = ['draft', 'in_review', 'effective', 'expired', 'rejected', 'archived'];
export const STATUS_LABEL: Record<DocumentStatus, string> = {
  draft: msg('Draf'), in_review: msg('Ditinjau'), effective: msg('Berlaku'), expired: msg('Kedaluwarsa'), rejected: msg('Ditolak'), archived: msg('Diarsipkan'),
};
export const VERSION_STATUS_LABEL: Record<string, string> = {
  draft: msg('Draf'), in_review: msg('Ditinjau'), approved: msg('Berlaku'), rejected: msg('Ditolak'), superseded: msg('Digantikan'),
};

/** DMS-FR-015 reminder thresholds (days before the expiry date) and DMS-FR-016 trash retention. */
export const EXPIRY_REMINDER_DAYS = [60, 30, 7] as const;
export const TRASH_DAYS = 30;

/**
 * Document status shown everywhere (DMS-FR-015/016): Diarsipkan when archived; with a version in force Berlaku, or
 * Kedaluwarsa once the expiry date has passed (WIB); otherwise the latest version's state. Same rule as `statusSql`.
 */
export function documentStatus(currentVersionId: string | null, latestStatus: string | null,
  life: { archivedAt: Date | null; expiryDate: string | null } = { archivedAt: null, expiryDate: null }, today = todayWib()): DocumentStatus {
  if (life.archivedAt) return 'archived';
  if (currentVersionId) return life.expiryDate && life.expiryDate < today ? 'expired' : 'effective';
  return latestStatus === 'in_review' ? 'in_review' : latestStatus === 'rejected' ? 'rejected' : 'draft';
}

/** DMS-FR-014/021 list and search parameters (URL state; invalid values fall back to "no filter"). */
export const SEARCH_SORTS = ['relevance', 'updated', 'number', 'title', 'expiry'] as const;
export const SEARCH_DATE_FIELDS = ['updated', 'effective', 'expiry'] as const;
const day = z.iso.date().optional().catch(undefined);
export const documentSearchParams = listParams.extend({
  category: z.uuid().optional().catch(undefined),
  folder: z.uuid().optional().catch(undefined),
  /** "0" = only the folder itself; anything else includes its subfolders. */
  sub: z.enum(['0', '1']).optional().catch(undefined),
  status: z.enum(DOCUMENT_STATUSES as [DocumentStatus, ...DocumentStatus[]]).optional().catch(undefined),
  confidentiality: z.enum(CONFIDENTIALITY as [Confidentiality, ...Confidentiality[]]).optional().catch(undefined),
  owner: z.uuid().optional().catch(undefined),
  dateField: z.enum(SEARCH_DATE_FIELDS).optional().catch(undefined),
  from: day,
  to: day,
  sort: z.enum(SEARCH_SORTS).optional().catch(undefined),
});
export type DocumentSearchParams = z.infer<typeof documentSearchParams>;
export const SORT_LABEL: Record<(typeof SEARCH_SORTS)[number], string> = {
  relevance: msg('Paling relevan'), updated: msg('Terakhir diperbarui'), number: msg('Nomor'), title: msg('Judul (A–Z)'), expiry: msg('Kedaluwarsa terdekat'),
};
export const DATE_FIELD_LABEL: Record<(typeof SEARCH_DATE_FIELDS)[number], string> = {
  updated: msg('Tanggal diperbarui'), effective: msg('Tanggal berlaku'), expiry: msg('Tanggal kedaluwarsa'),
};
