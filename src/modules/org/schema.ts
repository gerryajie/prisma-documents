import { z } from 'zod';
import { msg } from '@/i18n/translate';

const name = (min: string) => z.string().trim().min(2, min).max(120);
const checkbox = z.preprocess((v) => v === 'on' || v === 'true' || v === true, z.boolean());

/** DMS-FR-004. */
export const departmentInput = z.object({ name: name(msg('Nama departemen minimal 2 karakter.')) });
export type DepartmentInput = z.infer<typeof departmentInput>;

/** DMS-FR-006: the code prefixes document numbers (SOP-2026-0007), so it is fixed once documents use it. */
export const categoryInput = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9]{1,5}$/, msg('Kode 2–6 huruf besar atau angka, diawali huruf.')),
  name: name(msg('Nama kategori minimal 2 karakter.')),
  isActive: checkbox,
});
export type CategoryInput = z.infer<typeof categoryInput>;

/** DMS-FR-026 organisation settings (owner and admin). */
export const settingsInput = z.object({
  maxFileMb: z.coerce.number({ error: msg('Masukkan angka.') }).int(msg('Harus bilangan bulat.')).min(1, msg('Minimal 1 MB.')).max(100, msg('Maksimal 100 MB.')),
  storageQuotaMb: z.coerce.number({ error: msg('Masukkan angka.') }).int(msg('Harus bilangan bulat.')).min(10, msg('Minimal 10 MB.')).max(1_048_576, msg('Maksimal 1 TB.')),
});
export type SettingsInput = z.infer<typeof settingsInput>;
