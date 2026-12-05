import { FolderTree } from 'lucide-react';
import { Card, EmptyState, PageHeader } from '@/components/ui/display';
import { getT, pageTitle } from '@/i18n/server';
import { requireAppSession } from '@/modules/auth/context';

export const generateMetadata = pageTitle('Dashboard');

/** DMS-FR-017 placeholder until the document modules exist (TASKS D7). */
export default async function DashboardPage() {
  const [session, t] = await Promise.all([requireAppSession(), getT()]);
  return (
    <>
      <PageHeader title={t('Halo, {name}', { name: session.name.split(' ')[0]! })} description={t('Ringkasan dokumen {org}.', { org: session.tenantName })} />
      <Card>
        <EmptyState icon={FolderTree} title={t('Belum ada dokumen')} description={t('Folder dan dokumen akan muncul di sini setelah modul dokumen aktif.')} />
      </Card>
    </>
  );
}
