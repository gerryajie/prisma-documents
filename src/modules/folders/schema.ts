import { z } from 'zod';
import { msg } from '@/i18n/translate';
import { optionalUuid } from '@/modules/shared/policy';
import { LEVELS, type Level } from '@/modules/access/policy';

export const MAX_DEPTH = 5;

export const folderInput = z.object({
  name: z.string().trim().min(1, msg('Nama folder wajib diisi.')).max(120, msg('Nama folder maksimal 120 karakter.'))
    .refine((v) => !/[\\/]/.test(v), msg('Nama folder tidak boleh memuat garis miring.')),
  departmentId: optionalUuid,
});
export type FolderInput = z.infer<typeof folderInput>;

export const moveInput = z.object({ parentId: optionalUuid });

/** One principal per grant: "department:<uuid>" or "user:<uuid>" (a single select in the access dialog). */
export const grantInput = z.object({
  principal: z.string().regex(/^(department|user):[0-9a-f-]{36}$/i, msg('Pilih departemen atau pengguna.')),
  level: z.enum(LEVELS as [Level, ...Level[]], msg('Pilih tingkat akses.')),
});
export type GrantInput = z.infer<typeof grantInput>;

export const LEVEL_LABEL: Record<Level, string> = { view: msg('Lihat'), contribute: msg('Kontribusi'), manage: msg('Kelola') };
export const LEVEL_HINT: Record<Level, string> = {
  view: msg('Membaca dan mengunduh dokumen yang berlaku.'),
  contribute: msg('Juga mengunggah dokumen dan versi baru sebagai draf.'),
  manage: msg('Juga mengatur subfolder dan akses, serta meninjau dan menyetujui dokumen.'),
};
