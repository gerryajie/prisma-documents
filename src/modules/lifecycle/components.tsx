'use client';

import { Archive, ArchiveRestore, RotateCcw, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/overlay';
import { useToast } from '@/components/ui/toast';
import { useT } from '@/i18n/client';
import { archiveAction, purgeAction, restoreFromTrashAction, trashAction, unarchiveAction } from './actions';

/** DMS-FR-016: archive an effective document (it stays readable, nothing can change until it is unarchived). */
export function ArchiveButton({ documentId }: { documentId: string }) {
  const t = useT();
  const { toast } = useToast();
  return (
    <ConfirmDialog title={t('Arsipkan dokumen ini?')} description={t('Dokumen tetap dapat dibaca, tetapi tidak dapat diubah, diberi versi baru, atau ditinjau sampai arsipnya dibuka.')}
      confirmLabel={t('Arsipkan')}
      trigger={<Button variant="outline" data-testid="archive-document"><Archive /> {t('Arsipkan')}</Button>}
      onConfirm={async () => {
        const res = await archiveAction(documentId);
        if (res.error) toast({ tone: 'error', title: t('Gagal'), description: res.error });
        else toast({ tone: 'success', title: t('Dokumen diarsipkan') });
      }} />
  );
}

export function UnarchiveButton({ documentId }: { documentId: string }) {
  const t = useT();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  return (
    <Button variant="outline" loading={pending} data-testid="unarchive-document" onClick={() => start(async () => {
      const res = await unarchiveAction(documentId);
      if (res.error) toast({ tone: 'error', title: t('Gagal'), description: res.error });
      else toast({ tone: 'success', title: t('Arsip dokumen dibuka') });
    })}><ArchiveRestore /> {t('Buka arsip')}</Button>
  );
}

/** To the trash: restorable for 30 days by the document owner, an admin or the owner. */
export function TrashButton({ documentId }: { documentId: string }) {
  const t = useT();
  const { toast } = useToast();
  const router = useRouter();
  return (
    <ConfirmDialog title={t('Hapus dokumen ini?')} description={t('Dokumen dipindahkan ke tempat sampah dan dapat dipulihkan selama 30 hari oleh pemilik dokumen, Admin, atau Pemilik.')}
      confirmLabel={t('Pindahkan ke sampah')}
      trigger={<Button variant="outline" className="text-danger hover:bg-danger-soft hover:text-danger" data-testid="trash-document"><Trash2 /> {t('Hapus')}</Button>}
      onConfirm={async () => {
        const res = await trashAction(documentId);
        if (res.error) { toast({ tone: 'error', title: t('Gagal'), description: res.error }); return; }
        toast({ tone: 'success', title: t('Dokumen dipindahkan ke tempat sampah') });
        router.push(`/folders/${res.folderId}`);
      }} />
  );
}

export function RestoreFromTrashButton({ documentId, label }: { documentId: string; label: string }) {
  const t = useT();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  return (
    <Button variant="outline" size="sm" loading={pending} data-testid="restore-document" aria-label={t('Pulihkan {doc}', { doc: label })} onClick={() => start(async () => {
      const res = await restoreFromTrashAction(documentId);
      if (res.error) toast({ tone: 'error', title: t('Gagal'), description: res.error });
      else toast({ tone: 'success', title: t('Dokumen dipulihkan') });
    })}><RotateCcw /> {t('Pulihkan')}</Button>
  );
}

export function PurgeButton({ documentId, label }: { documentId: string; label: string }) {
  const t = useT();
  const { toast } = useToast();
  const text = t('Hapus permanen {doc}', { doc: label });
  return (
    <ConfirmDialog title={t('Hapus permanen?')} description={t('{doc} beserta semua versi dan filenya dihapus selamanya. Catatan audit tetap disimpan.', { doc: label })}
      confirmLabel={t('Hapus permanen')}
      trigger={<Button variant="ghost" size="icon" className="text-danger hover:bg-danger-soft hover:text-danger" aria-label={text} title={text} data-testid="purge-document"><Trash2 /></Button>}
      onConfirm={async () => {
        const res = await purgeAction(documentId);
        if (res.error) toast({ tone: 'error', title: t('Gagal'), description: res.error });
        else toast({ tone: 'success', title: t('Dokumen dihapus permanen') });
      }} />
  );
}
