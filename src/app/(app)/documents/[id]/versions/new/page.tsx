import { notFound } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/display';
import { DetailHeader } from '@/components/ui/page-parts';
import { Restricted } from '@/components/ui/restricted';
import { getT } from '@/i18n/server';
import { requireTenantContext } from '@/modules/auth/context';
import { documentsRepo } from '@/modules/documents/repository';
import { VersionUploadForm } from '@/modules/documents/upload-form';
import { NotFoundError } from '@/modules/shared/policy';

async function load(id: string) {
  const ctx = await requireTenantContext();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const repo = documentsRepo();
  try { return { doc: await repo.get(ctx, id), limits: await repo.limits(ctx) }; } catch (err) { if (err instanceof NotFoundError) notFound(); throw err; }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { doc } = await load((await params).id);
  const t = await getT();
  return { title: `${t('Unggah versi baru')} · ${doc.number}` };
}

/** DMS-FR-009: upload the next version of a document (Kontribusi, no open draft or review). */
export default async function NewVersionPage({ params }: { params: Promise<{ id: string }> }) {
  const { doc, limits } = await load((await params).id);
  const t = await getT();
  const back = { backHref: `/documents/${doc.id}`, backLabel: `${doc.number} · ${doc.title}` };
  if (!doc.can.newVersion) {
    return <Restricted title={t('Unggah versi baru')} heading={doc.can.edit && doc.openVersionNo ? t('Sudah ada draf versi {v}', { v: doc.openVersionNo }) : t('Anda tidak dapat mengunggah versi baru')}
      description={doc.can.edit ? t('Versi baru dapat diunggah setelah draf versi {v} ditinjau atau dibuang.', { v: doc.openVersionNo ?? doc.latestVersionNo }) : t('Mengunggah versi baru memerlukan hak Kontribusi atau Kelola di folder dokumen ini.')} />;
  }
  return (
    <>
      <DetailHeader {...back} title={t('Unggah versi baru')} subtitle={t('Disimpan sebagai draf versi {v}. Versi yang berlaku sekarang tetap dipakai sampai draf ini disetujui.', { v: doc.latestVersionNo + 1 })} />
      <Card className="max-w-3xl"><CardContent className="py-6">
        <VersionUploadForm documentId={doc.id} nextVersionNo={doc.latestVersionNo + 1} maxFileMb={limits.maxBytes / (1024 * 1024)} />
      </CardContent></Card>
    </>
  );
}
