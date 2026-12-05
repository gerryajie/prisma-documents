import Link from 'next/link';
import { FileQuestion } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, EmptyState } from '@/components/ui/display';
import { getT } from '@/i18n/server';

export default async function NotFound() {
  const t = await getT();
  return (
    <Card>
      <EmptyState icon={FileQuestion} title={t('Data tidak ditemukan')} description={t('Data ini tidak ada atau Anda tidak memiliki akses ke data tersebut.')}
        action={<Button asChild variant="outline"><Link href="/dashboard">{t('Kembali ke dashboard')}</Link></Button>} />
    </Card>
  );
}
