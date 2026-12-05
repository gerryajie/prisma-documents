import type { Translator } from '@/i18n/translate';

export interface NotificationView {
  id: string; kind: string; entityId: string | null; details: Record<string, unknown> | null; readAt: Date | null; createdAt: Date; actorName: string | null;
}

/** Headline and second line of a notification in the user's language (DMS-FR-019). Details hold labels only. */
export function describeNotification(t: Translator, n: NotificationView): { title: string; detail: string | null } {
  const d = n.details ?? {};
  const s = (k: string) => (typeof d[k] === 'string' || typeof d[k] === 'number' ? String(d[k]) : '');
  const actor = n.actorName ?? t('Seseorang');
  const doc = [s('number'), s('title')].filter(Boolean).join(' · ') || null;
  switch (n.kind) {
    case 'review_requested': return { title: t('{actor} meminta tinjauan versi {v}', { actor, v: s('version') }), detail: doc };
    case 'version_approved': return { title: t('{actor} menyetujui versi {v}', { actor, v: s('version') }), detail: doc };
    case 'version_rejected': return { title: t('{actor} menolak versi {v}', { actor, v: s('version') }), detail: s('note') || doc };
    case 'new_version': return { title: t('Versi {v} berlaku', { v: s('version') }), detail: doc };
    case 'expiry_reminder': return { title: t('Dokumen kedaluwarsa {date}', { date: s('date') ? t.date(s('date')) : '' }), detail: doc };
    default: return { title: n.kind, detail: null };
  }
}
