import type { categories } from '@/db/schema';
import { msg } from '@/i18n/translate';

/** DMS-FR-006 default categories; names are Indonesian source strings (translated in the UI). */
export const DEFAULT_CATEGORIES = [
  { code: 'KTR', name: msg('Kontrak') },
  { code: 'SOP', name: msg('SOP') },
  { code: 'KBJ', name: msg('Kebijakan') },
  { code: 'LGL', name: msg('Izin & Legal') },
  { code: 'KEU', name: msg('Keuangan') },
  { code: 'SRT', name: msg('Surat') },
  { code: 'TPL', name: msg('Template') },
  { code: 'LN', name: msg('Lainnya') },
] as const;

/** Built-in names are shown translated; names typed by an admin are shown as typed. */
export const categoryLabel = (t: (s: string) => string, name: string) => (DEFAULT_CATEGORIES.some((c) => c.name === name) ? t(name) : name);

/** Rows every new organisation starts with. Pure: used by registration and by the demo seed. */
export function defaultCategoryRows(tenantId: string): (typeof categories.$inferInsert)[] {
  return DEFAULT_CATEGORIES.map((c) => ({ tenantId, code: c.code, name: c.name }));
}
