import { Card, CardContent, PageHeader } from '@/components/ui/display';
import { Restricted } from '@/components/ui/restricted';
import { getT, pageTitle } from '@/i18n/server';
import { aiConfig } from '@/lib/ai-gateway';
import { requireTenantContext } from '@/modules/auth/context';
import { documentsRepo } from '@/modules/documents/repository';
import { UploadForm } from '@/modules/documents/upload-form';
import { categoryLabel } from '@/modules/org/defaults';
import { orgRepo } from '@/modules/org/repository';

export const generateMetadata = pageTitle('Unggah dokumen');

/** AI actions on this page can take longer than the default function timeout (Vercel). */
export const maxDuration = 90;

/** DMS-FR-007/008: upload a new document into a folder where the caller has Kontribusi or Kelola. */
export default async function NewDocumentPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireTenantContext();
  const t = await getT();
  const repo = documentsRepo();
  const [folders, cats, limits] = await Promise.all([repo.uploadFolders(ctx), orgRepo().categoryOptions(ctx), repo.limits(ctx)]);
  if (folders.length === 0) {
    return <Restricted title={t('Unggah dokumen')} heading={t('Belum ada folder untuk mengunggah')} description={t('Anda perlu hak Kontribusi atau Kelola di sebuah folder. Hubungi Admin atau manajer departemen Anda.')} />;
  }
  const wanted = (await searchParams).folder;
  return (
    <>
      <PageHeader title={t('Unggah dokumen')} description={t('Dokumen baru disimpan sebagai draf versi 1. Nomor dokumen dibuat otomatis dari kategori.')} />
      <Card className="max-w-3xl"><CardContent className="py-6">
        <UploadForm folders={folders} defaultFolderId={folders.some((f) => f.id === wanted) ? wanted! : null} maxFileMb={limits.maxBytes / (1024 * 1024)} aiEnabled={aiConfig() !== null}
          categories={cats.map((c) => ({ id: c.id, label: `${c.code} · ${categoryLabel(t, c.name)}` }))} />
      </CardContent></Card>
    </>
  );
}
