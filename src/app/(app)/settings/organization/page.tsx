import { Card, CardContent, CardHeader, CardTitle, PageHeader } from '@/components/ui/display';
import { Restricted } from '@/components/ui/restricted';
import { getT, pageTitle } from '@/i18n/server';
import { requireTenantContext } from '@/modules/auth/context';
import { SettingsForm } from '@/modules/org/components';
import { orgRepo } from '@/modules/org/repository';
import { isAdmin } from '@/modules/shared/policy';

export const generateMetadata = pageTitle('Organisasi');

/** DMS-FR-026: upload limit and storage quota (owner and admin). */
export default async function OrganizationSettingsPage() {
  const ctx = await requireTenantContext();
  const t = await getT();
  if (!isAdmin(ctx)) return <Restricted title={t('Organisasi')} heading={t('Akses terbatas')} description={t('Halaman ini hanya untuk Admin dan Pemilik.')} />;
  const s = await orgRepo().settings(ctx);
  return (
    <>
      <PageHeader title={t('Organisasi')} description={t('Batas unggahan dan kuota penyimpanan untuk {org}.', { org: s.name })} />
      <Card className="max-w-3xl">
        <CardHeader><CardTitle>{t('Unggahan dan penyimpanan')}</CardTitle></CardHeader>
        <CardContent><SettingsForm initial={{ maxFileMb: s.maxFileMb, storageQuotaMb: s.storageQuotaMb }} /></CardContent>
      </Card>
    </>
  );
}
