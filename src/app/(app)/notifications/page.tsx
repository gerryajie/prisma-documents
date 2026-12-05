import { Bell } from 'lucide-react';
import { Card, EmptyState, PageHeader } from '@/components/ui/display';
import { Pagination } from '@/components/ui/page-parts';
import { getT, pageTitle } from '@/i18n/server';
import { requireTenantContext } from '@/modules/auth/context';
import { NotificationList } from '@/modules/notifications/list';
import { notificationsRepo } from '@/modules/notifications/repository';
import { PAGE_SIZE, listParams } from '@/modules/shared/policy';

export const generateMetadata = pageTitle('Notifikasi');

/** DMS-FR-019 notification history. */
export default async function NotificationsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireTenantContext();
  const { page } = listParams.parse(await searchParams);
  const [{ rows, total }, t] = await Promise.all([notificationsRepo().list(ctx, page), getT()]);
  return (
    <>
      <PageHeader title={t('Notifikasi')} description={t('Permintaan tinjauan, keputusan persetujuan, versi baru dokumen yang Anda ikuti, dan pengingat kedaluwarsa.')} />
      <Card>
        {rows.length === 0 ? <EmptyState icon={Bell} title={t('Belum ada notifikasi.')} description={t('Notifikasi muncul saat ada pengajuan yang perlu Anda putuskan atau keputusan atas pengajuan Anda.')} /> : (
          <>
            <NotificationList items={rows} />
            <Pagination page={page} pageSize={PAGE_SIZE} total={total} basePath="/notifications" params={{}} />
          </>
        )}
      </Card>
    </>
  );
}
