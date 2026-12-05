import { Card, PageHeader } from '@/components/ui/display';
import { getT, pageTitle } from '@/i18n/server';
import { aiConfig } from '@/lib/ai-gateway';
import { askCatalogAction } from '@/modules/ai/actions';
import { AiChat } from '@/modules/ai/components';
import { requireAppSession } from '@/modules/auth/context';

export const generateMetadata = pageTitle('Tanya AI');

/** AI requests can take longer than the default function timeout (Vercel). */
export const maxDuration = 90;

/** "Tanya AI" (DMS-AI-005): questions over the metadata of the documents the caller may open. Rahasia is never sent. */
export default async function AssistantPage() {
  const [session, t] = await Promise.all([requireAppSession(), getT()]);
  return (
    <>
      <PageHeader title={t('Tanya AI')} description={t('Tanya jawab tentang daftar dokumen {org} yang dapat Anda buka: nomor, judul, kategori, status, dan tanggal.', { org: session.tenantName })} />
      <Card className="overflow-hidden">
        <AiChat ask={askCatalogAction} enabled={aiConfig() !== null} title="Prisma AI Assistant"
          intro={t('Jawaban hanya dari metadata dokumen yang boleh Anda lihat. Isi dokumen dan dokumen Rahasia tidak dikirim ke AI.')}
          suggestions={[t('Dokumen apa yang akan kedaluwarsa dalam 60 hari?'), t('SOP apa saja yang sedang berlaku?'), t('Dokumen apa yang masih menunggu tinjauan?'), t('Dokumen apa yang terakhir diperbarui?')]}
          placeholder={t('Tanya tentang dokumen…')} />
      </Card>
    </>
  );
}
