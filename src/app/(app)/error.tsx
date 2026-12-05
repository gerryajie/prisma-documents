'use client';

import { Button } from '@/components/ui/button';
import { Card, ErrorState } from '@/components/ui/display';
import { useT } from '@/i18n/client';

/** Error state for every app page (UI standard §4). Details are never shown to users; the digest helps support. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT();
  return (
    <Card>
      <ErrorState title={t('Terjadi kesalahan')} description={`${t('Halaman ini gagal dimuat. Silakan coba lagi.')}${error.digest ? ` (${t('Kode')}: ${error.digest})` : ''}`}
        action={<Button variant="outline" onClick={reset}>{t('Coba lagi')}</Button>} />
    </Card>
  );
}
